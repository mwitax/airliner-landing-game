import { clamp } from '../core/math';

export interface AudioParams {
  /** Gas generator speed of each engine, 0..1. */
  n: number[];
  /** Thrust as a fraction of maximum static thrust, negative in reverse. */
  thrustFrac: number;
  /** Propeller blade position: 0 forward pitch .. 1 full reverse pitch. */
  reverse: number;
  airspeed: number;
  groundSpeed: number;
  onGround: boolean;
  stallWarning: boolean;
  overspeed: boolean;
  gearMoving: boolean;
  flapsMoving: boolean;
  tailScrape: boolean;
  brakes: number;
  /** Overall level, used to quieten the menu's attract mode. */
  volume: number;
}

interface Voice {
  gain: GainNode;
}

/**
 * Procedural sound: every sound is synthesised with the Web Audio API, no
 * samples. Continuous voices are always running and only their levels move.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;

  private engines: { drone: OscillatorNode; droneFilter: BiquadFilterNode; droneGain: GainNode; whine: OscillatorNode; whineGain: GainNode }[] = [];
  private roarFilter!: BiquadFilterNode;
  private roar!: Voice;
  private windFilter!: BiquadFilterNode;
  private wind!: Voice;
  private hiss!: Voice;
  private rumble!: Voice;
  private horn!: Voice;
  private shaker!: Voice;
  private clacker!: Voice;
  private gearMotor!: Voice;
  private flapMotor!: Voice;
  private scrape!: Voice;

  muted = false;
  private outputLevel = 0.8;

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    compressor.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.outputLevel;
    this.master.connect(compressor);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Two engines, slightly detuned so they beat against each other.
    for (const detune of [1, 1.006]) {
      const drone = ctx.createOscillator();
      drone.type = 'sawtooth';
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.Q.value = 3;
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0;
      drone.connect(droneFilter).connect(droneGain).connect(this.master);
      drone.frequency.value = 40 * detune;
      drone.start();

      const whine = ctx.createOscillator();
      whine.type = 'sine';
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      whine.connect(whineGain).connect(this.master);
      whine.frequency.value = 800 * detune;
      whine.start();
      this.engines.push({ drone, droneFilter, droneGain, whine, whineGain });
    }

    this.roarFilter = ctx.createBiquadFilter();
    this.roarFilter.type = 'bandpass';
    this.roarFilter.Q.value = 0.7;
    this.roar = this.noiseVoice(this.roarFilter);

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.5;
    this.wind = this.noiseVoice(this.windFilter);

    this.hiss = this.noiseVoice(this.filter('highpass', 3500, 0.5));
    this.rumble = this.noiseVoice(this.filter('lowpass', 140, 0.8));
    this.scrape = this.noiseVoice(this.filter('bandpass', 1300, 2.5));
    this.gearMotor = this.noiseVoice(this.filter('bandpass', 520, 4));
    this.flapMotor = this.noiseVoice(this.filter('bandpass', 900, 6));

    this.horn = this.gatedTone('square', 420, 3.2, this.filter('lowpass', 1800, 0.7));
    this.clacker = this.gatedTone('square', 1900, 7, this.filter('bandpass', 1900, 3));
    this.shaker = this.gatedNoise(18, this.filter('bandpass', 55, 1.5));
  }

  private filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 1.5);
    return src;
  }

  private noiseVoice(filter: BiquadFilterNode): Voice {
    const gain = this.ctx!.createGain();
    gain.gain.value = 0;
    this.noiseSource().connect(filter).connect(gain).connect(this.master);
    return { gain };
  }

  /** A source switched on and off by a square-wave LFO, then a level control. */
  private gate(source: AudioNode, rate: number): Voice {
    const ctx = this.ctx!;
    const gateGain = ctx.createGain();
    gateGain.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = rate;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(gateGain.gain);
    lfo.start();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gateGain).connect(gain).connect(this.master);
    return { gain };
  }

  private gatedTone(type: OscillatorType, freq: number, rate: number, filter: BiquadFilterNode): Voice {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.start();
    osc.connect(filter);
    return this.gate(filter, rate);
  }

  private gatedNoise(rate: number, filter: BiquadFilterNode): Voice {
    this.noiseSource().connect(filter);
    return this.gate(filter, rate);
  }

  private set(param: AudioParam, value: number, tau = 0.06): void {
    param.setTargetAtTime(value, this.ctx!.currentTime, tau);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) this.set(this.master.gain, muted ? 0 : this.outputLevel, 0.05);
  }

  /** Silence everything while paused. */
  setSuspended(suspended: boolean): void {
    if (!this.ctx) return;
    if (suspended) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  update(p: AudioParams): void {
    if (!this.ctx) return;
    const vol = clamp(p.volume, 0, 1);
    const thr = clamp(Math.abs(p.thrustFrac), 0, 1);
    const rev = clamp(p.reverse, 0, 1);

    for (const [i, e] of this.engines.entries()) {
      const detune = i === 0 ? 1 : 1.006;
      const n = clamp(p.n[i], 0, 1);
      this.set(e.drone.frequency, (34 + 76 * n) * detune, 0.15);
      this.set(e.droneFilter.frequency, 220 + 1700 * thr + 500 * n, 0.15);
      this.set(e.droneGain.gain, vol * 0.16 * Math.pow(n, 1.3), 0.15);
      this.set(e.whine.frequency, (420 + 2000 * n) * detune, 0.2);
      this.set(e.whineGain.gain, vol * (n > 0.03 ? 0.004 + 0.01 * n : 0), 0.2);
    }
    const n = clamp((p.n[0] + p.n[1]) / 2, 0, 1);
    // Reversed blades churn the air: a louder, brighter roar for the same power.
    this.set(this.roarFilter.frequency, 160 + 750 * thr + 400 * rev, 0.15);
    this.set(this.roar.gain.gain, vol * (0.06 * n + 0.42 * thr * n + 0.3 * rev * n), 0.15);

    const v = Math.max(0, p.airspeed);
    this.set(this.windFilter.frequency, 300 + v * 7, 0.2);
    this.set(this.wind.gain.gain, vol * clamp((v / 110) ** 2, 0, 1.4) * 0.32, 0.2);
    this.set(this.hiss.gain.gain, vol * clamp((v - 50) / 100, 0, 1) * 0.05, 0.2);

    const roll = p.onGround ? clamp(Math.abs(p.groundSpeed) / 60, 0, 1) : 0;
    this.set(this.rumble.gain.gain, vol * (0.25 * roll + 0.1 * roll * p.brakes), 0.08);
    this.set(this.scrape.gain.gain, vol * (p.tailScrape ? 0.5 : 0), 0.03);
    this.set(this.gearMotor.gain.gain, vol * (p.gearMoving ? 0.05 : 0), 0.15);
    this.set(this.flapMotor.gain.gain, vol * (p.flapsMoving ? 0.035 : 0), 0.15);
    this.set(this.horn.gain.gain, vol * (p.stallWarning ? 0.11 : 0), 0.02);
    this.set(this.shaker.gain.gain, vol * (p.stallWarning ? 0.4 : 0), 0.02);
    this.set(this.clacker.gain.gain, vol * (p.overspeed ? 0.06 : 0), 0.02);
  }

  // ---- One-shot sounds -----------------------------------------------------

  private burst(opts: {
    duration: number;
    level: number;
    filter: BiquadFilterType;
    freq: number;
    freqEnd?: number;
    q?: number;
    attack?: number;
  }): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = opts.filter;
    f.Q.value = opts.q ?? 1;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.freqEnd) f.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.level), t + (opts.attack ?? 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + opts.duration + 0.05);
  }

  private tone(freq: number, freqEnd: number, duration: number, level: number, type: OscillatorType = 'sine'): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  /** Wheels hitting the runway: a thump scaled by sink rate, plus tyre chirp. */
  touchdown(sinkRate: number, isMain: boolean): void {
    const k = clamp(sinkRate / 4, 0.08, 1);
    this.burst({ duration: 0.35, level: (isMain ? 0.9 : 0.5) * k, filter: 'lowpass', freq: 220, freqEnd: 60 });
    this.tone(70, 38, 0.25, 0.5 * k);
    this.burst({ duration: 0.35, level: 0.25 + 0.2 * k, filter: 'bandpass', freq: 2600, freqEnd: 1900, q: 5 });
    this.burst({ duration: 0.25, level: 0.12, filter: 'bandpass', freq: 1500, q: 4 });
  }

  clunk(): void {
    this.burst({ duration: 0.12, level: 0.5, filter: 'lowpass', freq: 500 });
    this.tone(110, 70, 0.12, 0.25);
  }

  click(): void {
    this.tone(1800, 1500, 0.03, 0.08, 'square');
  }

  lightoff(): void {
    this.burst({ duration: 0.9, level: 0.6, filter: 'lowpass', freq: 900, freqEnd: 90, attack: 0.03 });
  }

  starter(): void {
    this.tone(200, 900, 1.5, 0.05, 'triangle');
  }

  crash(): void {
    this.burst({ duration: 3.2, level: 1, filter: 'lowpass', freq: 1400, freqEnd: 50, attack: 0.01 });
    this.burst({ duration: 1.6, level: 0.6, filter: 'bandpass', freq: 600, freqEnd: 120, q: 0.6 });
    this.tone(60, 25, 1.4, 0.8);
  }

  /** Short tone used when speech synthesis is unavailable. */
  beep(urgent: boolean): void {
    this.tone(urgent ? 900 : 700, urgent ? 900 : 700, 0.12, 0.12, 'square');
  }
}
