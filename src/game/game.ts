import { AudioEngine } from '../audio/audioEngine';
import { GpwsVoice } from '../audio/voice';
import { destinationRunway, gameConfig, runwayById, type TimeOfDay } from '../config/gameConfig';
import { physicsConfig } from '../config/physicsConfig';
import { clamp, DEG, expApproach, FT, KT, RAD } from '../core/math';
import { Controls } from '../input/controls';
import type { Keyboard } from '../input/keyboard';
import { flapParams, stallSpeed, vref } from '../sim/aero';
import { createAircraft, settleOnGround, stepAircraft, type AircraftState, type PilotCommands } from '../sim/aircraft';
import { Autopilot } from '../sim/autopilot';
import type { SimEvent } from '../sim/events';
import { createTrimmedAircraft } from '../sim/trim';
import { viewFromState, lerpView, type AircraftView } from '../sim/view';
import { randomWind, WindField, type WindSettings } from '../sim/wind';
import { papiState } from '../render/airport';
import { drawHud, hudScale, UI, type HudData } from '../render/hud';
import { PALETTES, type Palette } from '../render/palette';
import type { GhostRender, Renderer } from '../render/renderer';
import {
  drawCornerHelp,
  drawHelp,
  drawHint,
  drawMenu,
  drawPause,
  menuCardAt,
  pauseActionAt,
  replayBarSeekAt,
  resultsActionAt,
  drawReplayBar,
  drawResults,
  drawTouchdownFlash,
} from '../render/screens';
import { activeWarnings, CalloutSystem } from './callouts';
import type { LandingResult } from './grading';
import { LandingMonitor } from './landing';
import { FlightRecorder, ghostFromFrames, ghostPoseAt, loadGhost, ReplayPlayer, saveGhost, type GhostData } from './replay';

type Mode = 'menu' | 'flying' | 'paused' | 'results' | 'replay';
export type Scenario = 'approach' | 'flight';

const REPLAY_SPEEDS = [0.25, 0.5, 1, 2];

export interface DevOptions {
  scenario?: Scenario;
  autopilot?: boolean;
  skipSeconds?: number;
  timeOfDay?: TimeOfDay;
}

/** Owns the flight, the game modes and everything shown on screen. */
export class Game {
  private mode: Mode = 'menu';
  private pausedFrom: Mode = 'flying';
  private scenario: Scenario = 'approach';
  private menuChoice: Scenario = 'approach';

  private sim!: AircraftState;
  private wind!: WindField;
  private windSettings!: WindSettings;
  private palette: Palette = PALETTES.day;
  private readonly controls = new Controls();
  private autopilot: Autopilot | null = null;
  private landing = new LandingMonitor(true);
  private readonly recorder = new FlightRecorder();
  private replay: ReplayPlayer | null = null;
  private replayCam: 'follow' | 'runway' = 'runway';
  private readonly callouts = new CalloutSystem();
  private readonly events: SimEvent[] = [];
  private prevView!: AircraftView;
  private currView!: AircraftView;

  private ghost: GhostData | null = loadGhost();
  private showGhost = true;
  private newBest = false;
  private result: LandingResult | null = null;
  private resultsAt: number | null = null;

  private clock = 0;
  private callout: { text: string; at: number } | null = null;
  private tdFlash: { grade: string; detail: string; at: number } | null = null;
  private hint: { text: string; at: number } | null = null;
  /** Reverse thrust has been used or explained this session. */
  private reverseTaught = false;
  private showHelp = false;
  private showDebug = false;
  private snapCamera = true;
  private _simRate: 1 | 2 | 4 = 1;
  private speedTrend = 0;
  private lastAirspeed = 0;
  private fps = 60;

  readonly audio = new AudioEngine();
  private readonly voice: GpwsVoice;

  constructor(
    private readonly renderer: Renderer,
    private readonly kb: Keyboard,
    private readonly dev: DevOptions = {},
  ) {
    this.voice = new GpwsVoice((urgent) => this.audio.beep(urgent));
    if (dev.scenario) {
      this.startFlight(dev.scenario);
      if (dev.skipSeconds) this.fastForward(dev.skipSeconds);
    } else {
      this.startAttract();
    }
  }

  // ---- Flight setup -----------------------------------------------------------

  private pickPalette(seed: number): Palette {
    const tod = this.dev.timeOfDay ?? gameConfig.world.timeOfDay;
    if (tod !== 'random') return PALETTES[tod];
    const options: TimeOfDay[] = ['day', 'day', 'golden', 'dusk'];
    return PALETTES[options[seed % options.length]];
  }

  private setupApproach(): void {
    const dest = destinationRunway();
    const sc = gameConfig.scenarios.approach;
    const aim = dest.threshold + gameConfig.world.aimingPointM;
    const x = aim - sc.distanceM;
    const y = sc.distanceM * Math.tan(gameConfig.world.glideSlopeDeg * DEG);
    this.sim = createTrimmedAircraft({
      x,
      y,
      airspeed: sc.speedKt * KT,
      gamma: -gameConfig.world.glideSlopeDeg * DEG,
      flapStage: sc.flapStage,
      gearDown: sc.gearDown,
      wind: this.wind.sample(0, x, y),
    });
  }

  private setupGroundStart(): void {
    const origin = runwayById('A');
    this.sim = createAircraft({
      x: origin.threshold + gameConfig.scenarios.flight.startOffsetM,
      y: 3,
      flapStage: gameConfig.scenarios.flight.flapStage,
      engineRunning: false,
    });
    settleOnGround(this.sim);
  }

  get simRate(): 1 | 2 | 4 {
    return this.mode === 'flying' ? this._simRate : 1;
  }

  private resetFlightState(armed: boolean): void {
    this.controls.syncFrom(this.sim);
    this.landing = new LandingMonitor(armed);
    this.recorder.reset();
    this.callouts.reset();
    this.events.length = 0;
    this.result = null;
    this.resultsAt = null;
    this.newBest = false;
    this.tdFlash = null;
    this.callout = null;
    this.replay = null;
    this.prevView = viewFromState(this.sim);
    this.currView = this.prevView;
    this.lastAirspeed = this.sim.airspeed;
    this.speedTrend = 0;
    this.snapCamera = true;
    this._simRate = 1;
    this.renderer.resetEffects();
    this.voice.cancel();
  }

  startFlight(scenario: Scenario): void {
    // Restarting from the pause menu must undo the pause's audio suspend.
    this.audio.setSuspended(false);
    this.scenario = scenario;
    const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    this.windSettings = randomWind(seed);
    this.wind = new WindField(this.windSettings, seed);
    this.palette = this.pickPalette(seed);
    if (scenario === 'approach') this.setupApproach();
    else this.setupGroundStart();
    this.autopilot = this.dev.autopilot ? new Autopilot(destinationRunway()) : null;
    this.resetFlightState(scenario === 'approach');
    this.mode = 'flying';
    this.hint = {
      text:
        scenario === 'approach'
          ? 'Gear down (G) and flaps 2 (F) before 1,000 ft · keep two white, two red on the PAPI'
          : 'Press I to start the engines',
      at: this.clock,
    };
  }

  /** Menu background: the autopilot flies approaches on a loop. */
  private startAttract(): void {
    this.mode = 'menu';
    const seed = 4242 + Math.floor(Math.random() * 1000);
    this.windSettings = { headwindKt: 8, gustKt: 3, turbulence: 0.4 };
    this.wind = new WindField(this.windSettings, seed);
    this.palette = this.pickPalette(Math.floor(Math.random() * 4));
    this.setupApproach();
    // Join the approach part-way down so there is something to watch at once.
    this.autopilot = new Autopilot(destinationRunway());
    this.resetFlightState(true);
    this.fastForward(70);
    this.snapCamera = true;
  }

  private fastForward(seconds: number): void {
    const dt = 1 / physicsConfig.sim.hz;
    for (let i = 0; i < seconds / dt; i++) this.fixedUpdate(dt, true);
    this.snapCamera = true;
  }

  // ---- Simulation -------------------------------------------------------------

  private neutralCommands(): PilotCommands {
    return {
      stick: 0,
      throttle: 0,
      reverse: 0,
      brakes: 1,
      flapsSelect: this.sim.flapsSelect,
      gearDown: true,
      ignition: false,
      cutoff: false,
    };
  }

  fixedUpdate(dt: number, silent = false): void {
    const simulating = this.mode === 'flying' || this.mode === 'menu' || this.mode === 'results';
    if (!simulating) return;

    let cmd: PilotCommands;
    if (this.mode === 'results' || this.landing.phase === 'done') cmd = this.neutralCommands();
    else if (this.autopilot) cmd = this.autopilot.update(this.sim, dt);
    else {
      this.controls.update(dt, this.kb, this.sim.legs[0].contact);
      cmd = this.controls.commands();
    }

    this.events.length = 0;
    stepAircraft(this.sim, cmd, this.wind, dt, this.events);
    const tags: string[] = [];
    for (const e of this.events) {
      this.landing.onEvent(e, this.sim);
      const tag = this.handleEvent(e, silent);
      if (tag) tags.push(tag);
    }
    this.landing.update(this.sim);
    if (this.landing.phase === 'airborne' && this.recorder.touchdownT !== null) {
      this.recorder.clearTouchdown();
      this.tdFlash = null;
    }

    this.prevView = this.currView;
    this.currView = viewFromState(this.sim);
    this.recorder.push(this.currView, tags);

    if (this._simRate > 1 && !this.canAccelerate(this.currView)) {
      this._simRate = 1;
    }

    if (!silent && this.mode !== 'results') {
      for (const c of this.callouts.update(this.currView)) {
        this.voice.speak(c.speech, c.urgent);
        this.callout = { text: c.text, at: this.clock };
      }
    } else {
      this.callouts.update(this.currView);
    }

    if (this.landing.result && !this.result) this.onLandingFinished(this.landing.result);
    if (this.mode === 'menu' && this.result && this.sim.t - (this.landing.metrics.touchdown?.t ?? this.sim.t) > 25) {
      this.startAttract();
    }
  }

  /** Plays one-shot sounds and returns a replay tag for the event. */
  private handleEvent(e: SimEvent, silent: boolean): string | null {
    let tag: string | null = null;
    switch (e.type) {
      case 'touch':
        tag = `touch:${e.leg}:${e.sinkRate.toFixed(2)}`;
        if (e.leg === 'main') this.recorder.markTouchdown(this.sim.t);
        break;
      case 'gear':
        tag = e.what === 'moving' ? 'click' : 'clunk';
        break;
      case 'flaps':
        tag = 'click';
        break;
      case 'engine':
        tag = e.what === 'lightoff' ? 'lightoff' : e.what === 'starter' ? 'starter' : 'click';
        break;
      case 'crash':
        tag = 'crash';
        break;
      default:
        break;
    }
    if (tag && !silent && this.mode !== 'menu') this.playTag(tag);
    if (e.type === 'touch' && e.leg === 'main' && this.mode === 'flying' && !this.tdFlash) {
      const flash = this.landing.touchdownFlash();
      if (flash) {
        this.tdFlash = { ...flash, at: this.clock };
        this.callout = null;
      }
    }
    return tag;
  }

  private playTag(tag: string): void {
    if (tag.startsWith('touch:')) {
      const [, leg, sink] = tag.split(':');
      this.audio.touchdown(Number(sink), leg === 'main');
    } else if (tag === 'click') this.audio.click();
    else if (tag === 'clunk') this.audio.clunk();
    else if (tag === 'lightoff') this.audio.lightoff();
    else if (tag === 'starter') this.audio.starter();
    else if (tag === 'crash') this.audio.crash();
  }

  private onLandingFinished(r: LandingResult): void {
    this.result = r;
    if (this.mode === 'menu') return;
    this.resultsAt = this.clock + (r.destroyed ? 2.8 : 1.2);
    this.recorder.stopAfter(r.destroyed ? 4 : 2, this.sim.t);
    const dest = destinationRunway();
    const best = this.ghost?.score ?? -1;
    if (r.grade !== 'FAIL' && r.touchdown?.runwayId === dest.id && r.score > best && this.recorder.hasData) {
      this.ghost = ghostFromFrames(this.recorder.frames, dest.threshold, dest.id, r.score, r.grade);
      saveGhost(this.ghost);
      this.newBest = true;
    }
  }

  // ---- Input -----------------------------------------------------------------

  handleInput(): void {
    for (const { code, shift } of this.kb.drainPresses()) {
      if (!this.audio.ready) this.audio.init();
      if (code === 'KeyM') {
        this.audio.setMuted(!this.audio.muted);
        this.voice.muted = this.audio.muted;
        continue;
      }
      if (code === 'Slash' || code === 'F1') {
        this.showHelp = !this.showHelp;
        continue;
      }
      if (code === 'Backquote') {
        this.showDebug = !this.showDebug;
        continue;
      }
      if (code === 'Equal' || code === 'NumpadAdd') {
        this.zoom(1.2);
        continue;
      }
      if (code === 'Minus' || code === 'NumpadSubtract') {
        this.zoom(1 / 1.2);
        continue;
      }
      if (code === 'Digit0' || code === 'Numpad0') {
        this.renderer.cam.userZoom = 1;
        continue;
      }
      switch (this.mode) {
        case 'menu':
          this.menuKey(code);
          break;
        case 'flying':
          this.flyingKey(code, shift);
          break;
        case 'paused':
          if (code === 'Escape' || code === 'KeyP') this.resume();
          else if (code === 'Backspace') this.startFlight(this.scenario);
          else if (code === 'KeyQ') this.toMenu();
          break;
        case 'results':
          if (code === 'Enter' || code === 'NumpadEnter') this.startFlight(this.scenario);
          else if (code === 'KeyR' && this.recorder.hasData) this.startReplay();
          else if (code === 'KeyH') this.showGhost = !this.showGhost;
          else if (code === 'Escape') this.toMenu();
          break;
        case 'replay':
          this.replayKey(code);
          break;
      }
    }
  }

  zoom(factor: number): void {
    const c = gameConfig.camera;
    this.renderer.cam.userZoom = clamp(this.renderer.cam.userZoom * factor, c.minUserZoom, c.maxUserZoom);
  }

  /** A click at canvas CSS pixel (px, py). Handles menu cards, pause/results buttons, and replay seek. */
  click(px: number, py: number): void {
    if (!this.audio.ready) this.audio.init();
    const W = this.renderer.width;
    const H = this.renderer.height;
    if (this.mode === 'menu') {
      this.startFlight(menuCardAt(W, H, px, py) ?? this.menuChoice);
      return;
    }
    if (this.mode === 'paused') {
      const act = pauseActionAt(this.renderer.ctx, W, H, px, py);
      if (act === 'resume') this.resume();
      else if (act === 'restart') this.startFlight(this.scenario);
      else if (act === 'menu') this.toMenu();
      return;
    }
    if (this.mode === 'results' && this.result) {
      const act = resultsActionAt(this.renderer.ctx, W, H, this.result, this.recorder.hasData, this.showGhost, px, py);
      if (act === 'again') this.startFlight(this.scenario);
      else if (act === 'replay' && this.recorder.hasData) this.startReplay();
      else if (act === 'ghost') this.showGhost = !this.showGhost;
      else if (act === 'menu') this.toMenu();
      return;
    }
    if (this.mode === 'replay' && this.replay) {
      const viewH = H - UI.panelHeight * hudScale(W);
      const target = replayBarSeekAt(W, viewH, px, py);
      if (target !== null) {
        this.replay.seek(target);
        this.renderer.resetEffects();
        this.callouts.reset();
      }
    }
  }

  /** The menu highlight follows the pointer, so it always shows what a click will start. */
  pointerMove(px: number, py: number): void {
    if (this.mode !== 'menu') return;
    const card = menuCardAt(this.renderer.width, this.renderer.height, px, py);
    if (card) this.menuChoice = card;
  }

  private menuKey(code: string): void {
    if (code === 'Digit1' || code === 'Numpad1') this.startFlight('approach');
    else if (code === 'Digit2' || code === 'Numpad2') this.startFlight('flight');
    else if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'KeyW' || code === 'KeyS') {
      this.menuChoice = this.menuChoice === 'approach' ? 'flight' : 'approach';
    } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') this.startFlight(this.menuChoice);
  }

  private canAccelerate(v: AircraftView): boolean {
    const dest = destinationRunway();
    return (
      this.mode === 'flying' &&
      !v.legContact.some(Boolean) &&
      v.radioAlt > 500 * FT &&
      dest.threshold - v.x > 9000 &&
      activeWarnings(v).length === 0
    );
  }

  private flyingKey(code: string, shift: boolean): void {
    if (code === 'Escape' || code === 'KeyP') this.pause();
    else if (code === 'Backspace') this.startFlight(this.scenario);
    else if (code === 'KeyH') this.showGhost = !this.showGhost;
    else if (code === 'KeyT') {
      if (shift || this._simRate === 4) this._simRate = 1;
      else if (this.canAccelerate(this.currView)) this._simRate = this._simRate === 1 ? 2 : 4;
      else {
        this._simRate = 1;
        this.hint = { text: 'Cruise speed-up available airborne above 500 ft and >5 nm out', at: this.clock };
      }
    } else if (this.controls.press(code, shift)) {
      // Cockpit switch handled.
    }
  }

  private replayKey(code: string): void {
    const r = this.replay;
    if (!r) return;
    if (code === 'Space') r.paused = !r.paused;
    else if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const i = REPLAY_SPEEDS.indexOf(r.speed);
      const j = clamp(i + (code === 'ArrowRight' ? 1 : -1), 0, REPLAY_SPEEDS.length - 1);
      r.speed = REPLAY_SPEEDS[j];
    } else if (code === 'KeyC') this.replayCam = this.replayCam === 'runway' ? 'follow' : 'runway';
    else if (code === 'KeyR') {
      r.restart();
      this.renderer.resetEffects();
      this.callouts.reset();
    } else if (code === 'Escape' || code === 'Enter') {
      this.mode = 'results';
      this.renderer.resetEffects();
      this.snapCamera = true;
    } else if (code === 'KeyH') this.showGhost = !this.showGhost;
  }

  private pause(): void {
    this.pausedFrom = this.mode;
    this.mode = 'paused';
    this.audio.setSuspended(true);
    this.voice.cancel();
  }

  private resume(): void {
    this.mode = this.pausedFrom;
    this.audio.setSuspended(false);
  }

  /** Called when the tab is hidden. */
  autoPause(): void {
    if (this.mode === 'flying') this.pause();
  }

  private toMenu(): void {
    this.audio.setSuspended(false);
    this.startAttract();
  }

  private startReplay(): void {
    this.replay = new ReplayPlayer(this.recorder.frames.slice());
    this.mode = 'replay';
    this.replayCam = 'runway';
    this.renderer.resetEffects();
    this.callouts.reset();
    this.snapCamera = true;
  }

  // ---- Frame ------------------------------------------------------------------

  render(frameDt: number, alpha: number): void {
    this.clock += frameDt;
    this.fps = expApproach(this.fps, 1 / Math.max(frameDt, 1e-3), 0.5, frameDt);

    if (this.mode === 'results' && this.resultsAt === null) this.resultsAt = this.clock;
    if (this.mode === 'flying' && this.resultsAt !== null && this.clock >= this.resultsAt) this.mode = 'results';

    let view: AircraftView;
    let simDt = frameDt;
    if (this.mode === 'replay' && this.replay) {
      const before = this.replay.time;
      for (const tag of this.replay.advance(frameDt)) this.playTag(tag);
      simDt = this.replay.time - before;
      view = this.replay.view();
      for (const c of this.callouts.update(view)) {
        if (simDt > 0) {
          this.voice.speak(c.speech, c.urgent);
          this.callout = { text: c.text, at: this.clock };
        }
      }
    } else {
      view = lerpView(this.prevView, this.currView, alpha);
      if (this.mode === 'paused') simDt = 0;
    }

    if (simDt > 0) {
      const trend = ((view.airspeed - this.lastAirspeed) / simDt) * 10;
      this.speedTrend = expApproach(this.speedTrend, Number.isFinite(trend) ? trend : 0, 0.6, simDt);
    }
    this.lastAirspeed = view.airspeed;

    this.updateHints(view);
    this.updateAudio(view);

    const ctx = this.renderer.beginFrame();
    const dest = destinationRunway();
    this.renderer.renderWorld({
      view,
      time: this.clock,
      dt: simDt,
      palette: this.palette,
      headwindKt: this.windSettings.headwindKt,
      ghost: this.ghostRender(view),
      camera: this.mode === 'menu' ? 'menu' : this.mode === 'replay' ? this.replayCam : 'follow',
      runwayCamX: dest.threshold + (this.result?.touchdown?.distance ?? 300),
      snapCamera: this.snapCamera,
    });
    this.snapCamera = false;

    const W = this.renderer.width;
    const H = this.renderer.height;
    if (this.mode === 'menu') {
      drawMenu(ctx, W, H, {
        selected: this.menuChoice,
        best: this.ghost ? { score: this.ghost.score, grade: this.ghost.grade } : null,
        audioReady: this.audio.ready,
        time: this.clock,
      });
      return;
    }

    const scale = hudScale(W);
    drawHud(ctx, this.hudData(view), W, H, scale);
    const viewH = H - UI.panelHeight * scale;
    if (this.tdFlash && this.mode === 'flying') drawTouchdownFlash(ctx, W, viewH, this.tdFlash, this.clock - this.tdFlash.at);
    if (this.hint && this.mode === 'flying') drawHint(ctx, W, viewH, this.hint.text, this.clock - this.hint.at);
    if (this.mode === 'flying') drawCornerHelp(ctx, W);
    if (this.mode === 'replay' && this.replay) {
      drawReplayBar(ctx, W, viewH, {
        progress: this.replay.progress,
        speed: this.replay.speed,
        paused: this.replay.paused,
        camera: this.replayCam,
        finished: this.replay.finished,
      });
    }
    if (this.mode === 'results' && this.result) {
      drawResults(ctx, W, H, this.result, this.newBest, this.recorder.hasData, this.showGhost);
    }
    if (this.mode === 'paused') drawPause(ctx, W, H);
    else if (this.showHelp) drawHelp(ctx, W, H);
    if (this.showDebug) this.drawDebug(ctx, view);
  }

  private updateHints(v: AircraftView): void {
    if (this.mode !== 'flying') return;
    const dest = destinationRunway();
    // Past the far end and still flying: the restart prompt stays up whatever hint came before.
    const pastEnd = v.x > dest.threshold + dest.length + 200 && v.radioAlt > 20;
    if (pastEnd && this.landing.phase !== 'done') {
      // Backspace restarts the current scenario, which for the full flight is a cold start at the origin.
      const again = this.scenario === 'approach' ? 'fly the approach again' : 'start the flight again';
      const text = `Missed the runway: press Backspace to ${again}`;
      if (this.hint?.text !== text) this.hint = { text, at: this.clock };
      return;
    }
    // On the first landing of the session, point out reverse thrust once the mains are down.
    if (v.reverse > 0) this.reverseTaught = true;
    if (!this.reverseTaught && v.legContact[0] && this.landing.phase === 'landing' && v.vx > 40 * KT) {
      this.reverseTaught = true;
      this.hint = { text: 'Reverse thrust: pull to idle (X or ↓), then press ↓ again', at: this.clock };
    }
    if (!this.hint) return;
    const age = this.clock - this.hint.at;
    if (this.hint.text.startsWith('Reverse') || this.hint.text.startsWith('Cruise')) {
      if (age > 7 || v.reverse > 0) this.hint = null;
    } else if (this.scenario === 'flight') {
      if (v.engineMode === 'running' && this.hint.text.startsWith('Press I')) {
        this.hint = { text: 'Full throttle (↑), rotate at 105 kt (←), then gear up (G)', at: this.clock };
      } else if (v.radioAlt > 60 && this.hint.text.startsWith('Full throttle')) {
        this.hint = { text: `Fly to ${dest.name}, then descend onto the 3° glide path`, at: this.clock };
      } else if (this.hint.text.startsWith('Fly to') && age > 8) {
        this.hint = null;
      }
    } else if (age > 9) {
      this.hint = null;
    }
  }

  private updateAudio(v: AircraftView): void {
    if (!this.audio.ready) return;
    const flying = !v.legContact.some(Boolean);
    const stallWarning = flying && v.airspeed > 20 && v.alpha > flapParams(v.flapsPos).stallAlpha - physicsConfig.limits.stallWarningMargin;
    this.audio.update({
      n: v.n,
      thrustFrac: v.thrust / physicsConfig.engine.maxStaticThrust,
      reverse: v.reverser,
      airspeed: v.airspeed,
      groundSpeed: v.vx,
      onGround: !flying,
      stallWarning: stallWarning && !v.crashed,
      overspeed: v.airspeed > physicsConfig.limits.vmoKt * KT,
      gearMoving: v.gearPos > 0.001 && v.gearPos < 0.999,
      flapsMoving: Math.abs(v.flapsPos - v.flapsSelect) > 0.01,
      tailScrape: v.tailContact && Math.abs(v.vx) > 2,
      brakes: v.brakes,
      volume: this.mode === 'menu' ? 0.25 : this.mode === 'results' ? 0.6 : 1,
    });
  }

  private ghostRender(v: AircraftView): GhostRender | null {
    const g = this.ghost;
    if (!g || !this.showGhost || this.mode === 'menu') return null;
    const dest = runwayById(g.runwayId);
    const pose = ghostPoseAt(g, v.x - dest.threshold);
    return {
      path: g.samples.map((s) => ({ x: s.x + dest.threshold, y: s.y })),
      // In a replay the ghost is usually this same landing, so only its path is shown.
      pose: pose && this.mode !== 'replay'
        ? {
            x: pose.x + dest.threshold,
            y: pose.y,
            pitch: pose.pitch,
            flapsPos: pose.flapsPos,
            gearPos: pose.gearPos,
            elevator: 0,
            spoilers: 0,
            legComp: [0, 0],
            wheelAngle: [0, 0],
            n: 0.7,
            engineRunning: true,
          }
        : null,
    };
  }

  private hudData(v: AircraftView): HudData {
    const dest = destinationRunway();
    const aimX = dest.threshold + gameConfig.world.aimingPointM;
    const eye = this.renderer.eyePoint(v);
    const dist = aimX - eye.x;
    const airborne = !v.legContact.some(Boolean);
    const gsDev =
      airborne && v.radioAlt > 150 * FT && dist < 20000
        ? Math.atan2(eye.y, dist) * RAD - gameConfig.world.glideSlopeDeg
        : null;
    const stage = Math.ceil(v.flapsPos - 0.05);
    let maxKt = physicsConfig.limits.vmoKt;
    if (v.flapsPos > 0.05) maxKt = Math.min(maxKt, flapParams(stage).maxSpeedKt);
    if (v.gearPos > 0.05) maxKt = Math.min(maxKt, physicsConfig.gear.maxExtendedSpeedKt);

    const distToThreshold = dest.threshold - v.x;
    const papiRelevant = airborne && distToThreshold > 0 && distToThreshold <= 10000;
    const flashShowing = this.tdFlash !== null && this.clock - this.tdFlash.at < 3.2;

    return {
      view: v,
      vrefKt: vref(physicsConfig.aero.flaps.length - 1) / KT,
      stallKt: stallSpeed(v.flapsPos) / KT,
      maxKt,
      runway: dest,
      distToThreshold,
      headwindKt: this.windSettings.headwindKt,
      gustKt: this.windSettings.gustKt,
      papi: papiRelevant ? papiState(eye.x - dest.threshold, eye.y) : null,
      gsDevDeg: gsDev,
      simRate: this.simRate,
      warnings: activeWarnings(v),
      callout: !flashShowing && this.callout ? { text: this.callout.text, age: this.clock - this.callout.at } : null,
      trim: v.elevator - v.stick,
      thrustFrac: v.thrust / physicsConfig.engine.maxStaticThrust,
      speedTrendKt: this.speedTrend / KT,
      vsd: {
        runways: gameConfig.world.runways,
        aimX,
        glideDeg: gameConfig.world.glideSlopeDeg,
        ghost: this.showGhost ? this.ghost : null,
        destination: dest,
      },
      modeLabel: this.scenario,
      time: this.clock,
    };
  }

  private drawDebug(ctx: CanvasRenderingContext2D, v: AircraftView): void {
    const s = this.sim;
    const lines = [
      `fps ${this.fps.toFixed(0)}  mode ${this.mode}  t ${s.t.toFixed(1)}`,
      `alpha ${(v.alpha * RAD).toFixed(2)}°  gamma ${(v.gamma * RAD).toFixed(2)}°  pitch ${(v.pitch * RAD).toFixed(2)}°`,
      `CL ${s.cl.toFixed(3)}  stall ${s.stall.toFixed(2)}  buffet ${s.buffet.toFixed(2)}  GE ${s.groundEffect.toFixed(2)}`,
      `thrust ${(s.thrust / 1000).toFixed(1)} kN  N ${(s.engine.n * 100).toFixed(1)}%  rev ${s.reverse.toFixed(2)}/${s.reverser.toFixed(2)}  g ${s.gLoad.toFixed(2)}`,
      `wind ${(-v.windX / KT).toFixed(1)} kt head  ${v.windY.toFixed(2)} m/s vert`,
      `elev ${v.elevator.toFixed(2)}  stick ${v.stick.toFixed(2)}  trim ${s.trim.toFixed(2)}`,
      `legs ${s.legs.map((l) => `${l.compression.toFixed(2)}m/${(l.load / 1000).toFixed(0)}kN`).join('  ')}`,
      `RA ${(v.radioAlt / FT).toFixed(0)} ft  x ${v.x.toFixed(0)}  y ${v.y.toFixed(1)}`,
    ];
    ctx.font = `12px ${UI.mono}`;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(10, 70, 470, lines.length * 16 + 12);
    ctx.fillStyle = '#9effc0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, 18, 78 + i * 16));
  }
}
