import { gameConfig } from '../config/gameConfig';
import { clamp, expApproach, lerp } from '../core/math';

const C = gameConfig.camera;

export interface Projected {
  sx: number;
  sy: number;
  /** Perspective scale at this depth (1 in the aircraft's plane). */
  s: number;
}

export interface CameraTarget {
  x: number;
  y: number;
  vx: number;
  radioAlt: number;
}

/**
 * Side-on camera with one-point perspective in depth. The aircraft flies in
 * the z = 0 plane; positive z is toward the viewer. Everything at z = 0 is
 * drawn at `ppm` pixels per metre; farther objects shrink toward the horizon.
 */
export class Camera {
  x = 0;
  y = 0;
  ppm = 6;
  userZoom = 1;
  /** Screen size in CSS pixels, and the height of the world viewport above the panel. */
  width = 1280;
  height = 720;
  viewHeight = 560;
  /** Screen y of the horizon (vanishing line). */
  horizonY = 300;
  shakeX = 0;
  shakeY = 0;
  private shakeAmp = 0;
  private lookOffset = 0;
  private floorY = 0;
  readonly viewerDistance = C.viewerDistance;

  get cx(): number {
    return this.width / 2;
  }

  get cy(): number {
    return this.viewHeight / 2;
  }

  resize(width: number, height: number, panelHeight: number): void {
    this.width = width;
    this.height = height;
    this.viewHeight = Math.max(200, height - panelHeight);
  }

  /** Visible world width in metres at the aircraft's plane for a height above ground. */
  private viewWidthFor(radioAlt: number): number {
    const t = Math.pow(clamp(radioAlt / C.highAltitudeM, 0, 1), 0.6);
    return Math.exp(lerp(Math.log(C.groundViewM), Math.log(C.highViewM), t)) / this.userZoom;
  }

  follow(target: CameraTarget, dt: number, snap = false): void {
    const base = Math.min(this.width, this.viewHeight * 2.0);
    const ppmTarget = base / this.viewWidthFor(target.radioAlt);
    this.ppm = snap ? ppmTarget : expApproach(this.ppm, ppmTarget, C.zoomTau, dt);

    const visibleW = this.width / this.ppm;
    const offsetTarget = clamp(target.vx * C.lookAhead, -visibleW * 0.25, visibleW * 0.22);
    this.lookOffset = snap ? offsetTarget : expApproach(this.lookOffset, offsetTarget, 0.6, dt);
    // Keep the ground at least a quarter of the way up from the bottom of the view.
    const floorTarget = (this.viewHeight * 0.25) / this.ppm;
    this.floorY = snap ? floorTarget : expApproach(this.floorY, floorTarget, 0.3, dt);

    this.x = target.x + this.lookOffset;
    // Keep the aircraft clear of the mountain ridge and reveal the runway earlier.
    this.y = Math.max(target.y - (this.viewHeight * 0.065) / this.ppm, this.floorY);
    this.updateHorizon();
    this.updateShake(dt);
  }

  /** Fixed camera, e.g. the replay's runway-side view. */
  setView(x: number, y: number, ppm: number, dt: number): void {
    this.x = x;
    this.y = y;
    this.ppm = ppm;
    this.updateHorizon();
    this.updateShake(dt);
  }

  private updateHorizon(): void {
    const groundLine = this.cy + this.y * this.ppm;
    this.horizonY = Math.min(this.viewHeight * 0.68, groundLine - this.viewHeight * 0.24);
  }

  addShake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  private updateShake(dt: number): void {
    if (dt <= 0) return;
    this.shakeAmp = expApproach(this.shakeAmp, 0, 0.25, dt);
    this.shakeX = (Math.random() * 2 - 1) * this.shakeAmp;
    this.shakeY = (Math.random() * 2 - 1) * this.shakeAmp;
  }

  scaleAt(z: number): number {
    return this.viewerDistance / (this.viewerDistance - z);
  }

  project(x: number, y: number, z = 0): Projected {
    const s = this.scaleAt(z);
    const sx = this.cx + (x - this.x) * this.ppm * s + this.shakeX;
    const ortho = this.cy - (y - this.y) * this.ppm;
    const sy = this.horizonY + (ortho - this.horizonY) * s + this.shakeY;
    return { sx, sy, s };
  }

  /** World x range visible at depth z, with a margin in metres. */
  visibleXRange(z: number, margin = 0): [number, number] {
    const s = this.scaleAt(z);
    const half = this.width / 2 / (this.ppm * s);
    return [this.x - half - margin, this.x + half + margin];
  }

  /** Screen y of the ground line at depth 0. */
  get groundLineY(): number {
    return this.project(this.x, 0, 0).sy;
  }
}
