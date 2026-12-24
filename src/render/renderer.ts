import { gameConfig, isOnRunwaySurface } from '../config/gameConfig';
import { physicsConfig } from '../config/physicsConfig';
import { clamp } from '../core/math';
import type { AircraftView } from '../sim/view';
import { drawAirportBuildings, drawAirportGround, drawAirportLights, drawWindsock, runwayVisible } from './airport';
import { drawAircraft, drawShadow, poseFromView, type AircraftPose } from './aircraftDraw';
import { Camera } from './camera';
import type { Palette } from './palette';
import { Particles } from './particles';
import { Scenery } from './scenery';

export interface GhostRender {
  pose: AircraftPose | null;
  path: { x: number; y: number }[];
}

export interface SceneInput {
  view: AircraftView;
  /** Simulation seconds for lights and windsock animation. */
  time: number;
  /** Seconds of simulated time since the last frame (scaled in slow-motion replays). */
  dt: number;
  palette: Palette;
  headwindKt: number;
  ghost: GhostRender | null;
  camera: 'follow' | 'runway' | 'menu';
  /** Anchor x for the runway camera. */
  runwayCamX: number;
  snapCamera: boolean;
}

const LEGS = physicsConfig.gear.legs;

/** Draws the world: sky, scenery, airports, the aircraft and effects. */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly cam = new Camera();
  readonly particles = new Particles();
  private readonly scenery = new Scenery();
  private dpr = 1;
  private propAngle = 0;
  private prevContact: boolean[] = [false, false];
  private prevCrashed = false;
  private prevTail = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
  }

  get width(): number {
    return this.cam.width;
  }

  get height(): number {
    return this.cam.height;
  }

  resize(panelHeight: number): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.cam.resize(w, h, panelHeight);
  }

  /** Reset per-flight visual state (particles, edge detectors). */
  resetEffects(): void {
    this.particles.clear();
    this.prevContact = [false, false];
    this.prevCrashed = false;
    this.prevTail = false;
  }

  /** Start drawing a frame in CSS pixels. */
  beginFrame(): CanvasRenderingContext2D {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    return ctx;
  }

  renderWorld(scene: SceneInput): void {
    const ctx = this.ctx;
    const cam = this.cam;
    const v = scene.view;
    const p = scene.palette;

    if (scene.camera === 'runway') {
      // Trackside camera near the touchdown point: the aircraft flies into frame, past it and away.
      const ppm = Math.min(cam.width, cam.viewHeight * 2) / 260;
      const halfView = cam.width / ppm / 2;
      const offset = clamp(scene.runwayCamX - v.x, -halfView * 0.6, halfView * 0.6);
      cam.setView(v.x + offset, Math.max((cam.viewHeight * 0.25) / ppm, v.y * 0.7), ppm, scene.dt);
    } else if (scene.camera === 'menu') {
      // Reserve the left third for the flight selector. Hold the airframe in
      // frame while the runway rises into view underneath it.
      const portrait = cam.width < cam.height * 0.95;
      const ppm = Math.min(cam.width / (portrait ? 40 : 60), cam.height / 24);
      const sx = cam.width * (portrait ? 0.5 : 0.694);
      const sy = cam.height * (portrait ? 0.23 : 0.389);
      const floor = cam.height * (portrait ? 0.42 : 0.78);
      cam.setView(v.x + (cam.cx - sx) / ppm, Math.max(v.y + (sy - cam.cy) / ppm, (floor - cam.cy) / ppm), ppm, scene.dt);
      cam.horizonY = cam.height * (portrait ? 0.34 : 0.635);
    } else {
      cam.follow({ x: v.x, y: v.y, vx: v.vx, radioAlt: v.radioAlt }, scene.dt, scene.snapCamera);
    }
    this.emitEffects(v, scene.dt);
    this.particles.update(scene.dt, v.windX);
    this.propAngle += v.engines[1].n * 26 * scene.dt;

    this.scenery.drawSky(ctx, cam, p, v.y);
    this.scenery.drawClouds(ctx, cam, p, false);
    this.scenery.drawMountains(ctx, cam, p);
    this.scenery.drawGround(ctx, cam, p);
    this.scenery.drawTrees(ctx, cam, p);

    const eye = this.eyePoint(v);
    for (const r of gameConfig.world.runways) {
      if (!runwayVisible(cam, r)) continue;
      drawAirportGround(ctx, cam, p, r);
      drawAirportBuildings(ctx, cam, p, r);
      drawWindsock(ctx, cam, r, scene.headwindKt, scene.time);
      drawAirportLights(ctx, cam, p, r, scene.time, { x: eye.x, y: eye.y });
    }

    const pose = poseFromView(v);
    const sunSlope = (p.sunX > 0.5 ? 1 : -1) * (0.25 + p.sunY * 3);
    drawShadow(ctx, cam, pose, p.shadow, sunSlope);

    if (scene.ghost) this.drawGhost(scene.ghost);

    drawAircraft(ctx, cam, pose, {
      propAngle: this.propAngle,
      time: scene.time,
      lights: p.lights,
      crashed: v.crashed !== null,
    });
    this.particles.draw(ctx, cam);
    this.scenery.drawForeground(ctx, cam, p);
    this.scenery.drawClouds(ctx, cam, p, true);

    // Dusk dims the whole scene slightly, lights excepted.
    if (p.lights > 0.9) {
      ctx.fillStyle = 'rgba(10,8,30,0.12)';
      ctx.fillRect(0, 0, cam.width, cam.height);
    }
  }

  /** Pilot's eye point in world space, for the PAPI. */
  eyePoint(v: AircraftView): { x: number; y: number } {
    const c = Math.cos(v.pitch);
    const s = Math.sin(v.pitch);
    return { x: v.x + 11.6 * c - 0.9 * s, y: v.y + 11.6 * s + 0.9 * c };
  }

  private drawGhost(g: GhostRender): void {
    const ctx = this.ctx;
    const cam = this.cam;
    if (g.path.length > 1) {
      ctx.strokeStyle = 'rgba(127,232,255,0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      let started = false;
      for (const pt of g.path) {
        const pr = cam.project(pt.x, pt.y, 0);
        if (pr.sx < -200 || pr.sx > cam.width + 200) {
          started = false;
          continue;
        }
        if (!started) ctx.moveTo(pr.sx, pr.sy);
        else ctx.lineTo(pr.sx, pr.sy);
        started = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (g.pose) drawAircraft(ctx, cam, g.pose, { propAngle: 0, time: 0, lights: 0, ghost: true });
  }

  private emitEffects(v: AircraftView, dt: number): void {
    if (dt <= 0) return;
    const c = Math.cos(v.pitch);
    const s = Math.sin(v.pitch);
    const weight = physicsConfig.airframe.mass * physicsConfig.environment.gravity;
    LEGS.forEach((lc, i) => {
      const contact = v.legContact[i];
      const wx = v.x + lc.x * c - lc.y * s;
      if (contact && !this.prevContact[i]) {
        this.cam.addShake(clamp(-v.vy * (i === 0 ? 2.5 : 1.5), 0.5, 10));
      }
      if (contact) {
        const load = (v.legLoad[i] ?? 0) / weight;
        const slip = v.slip[i] ?? 0;
        if (slip > 2.5 && load > 0.05) {
          const intensity = clamp((slip / 35) * (0.4 + load), 0, 1);
          if (Math.random() < 0.5 + intensity) this.particles.tyreSmoke(wx, intensity, v.vx);
        }
        if (!isOnRunwaySurface(wx) && Math.abs(v.vx) > 4 && Math.random() < 0.6) this.particles.dust(wx, v.vx);
      }
      this.prevContact[i] = contact;
    });
    if (v.reverser > 0.35 && v.legContact[0] && Math.abs(v.vx) > 5) {
      const intensity = clamp((v.reverser - 0.3) * (Math.abs(v.vx) / 45), 0.15, 1);
      if (Math.random() < 32 * dt) this.particles.reverseSpray(v.x + 4.5 * c, 0.7, v.vx, intensity);
    }
    if (v.tailContact && Math.abs(v.vx) > 2) {
      const tx = v.x - 9 * c + 0.95 * s;
      this.particles.sparks(tx, v.vx);
      if (!this.prevTail) this.cam.addShake(5);
    }
    this.prevTail = v.tailContact;
    if (v.crashed && !this.prevCrashed) {
      this.particles.explosion(v.x, Math.max(1, v.y), v.vx);
      this.cam.addShake(16);
    }
    if (v.engines.some((e) => e.fire !== null) && Math.random() < 60 * dt) {
      this.particles.engineFire(v.x + 1.5 * c - 1.2 * s, v.y + 1.5 * s + 1.2 * c, v.vx);
    }
    if (v.crashed && Math.random() < 0.9) this.particles.burn(v.x, Math.max(1, v.y - 1.5));
    this.prevCrashed = v.crashed !== null;
    if (v.buffet > 0.05 && !v.legContact.some(Boolean)) this.cam.addShake(v.buffet * 3);
  }
}
