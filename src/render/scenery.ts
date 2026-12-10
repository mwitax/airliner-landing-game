import { gameConfig } from '../config/gameConfig';
import { clamp, lerp } from '../core/math';
import { hash01, mulberry32, Noise1D } from '../core/random';
import type { Camera } from './camera';
import type { Palette } from './palette';

type Ctx = CanvasRenderingContext2D;

interface CloudLayer {
  z: number;
  cell: number;
  density: number;
  y: [number, number];
  w: [number, number];
  alpha: number;
}

const CLOUD_LAYERS: CloudLayer[] = [
  { z: -3500, cell: 1500, density: 0.65, y: [900, 2600], w: [800, 1700], alpha: 0.8 },
  { z: -1200, cell: 750, density: 0.5, y: [500, 1800], w: [320, 760], alpha: 0.85 },
  { z: -300, cell: 480, density: 0.35, y: [260, 1300], w: [160, 380], alpha: 0.9 },
  { z: 30, cell: 950, density: 0.22, y: [200, 1100], w: [120, 260], alpha: 0.5 },
];

const FIELD_BANDS = [
  { zNear: -1300, zFar: -3200, cell: 900, salt: 11 },
  { zNear: -520, zFar: -1300, cell: 520, salt: 12 },
  { zNear: -240, zFar: -520, cell: 280, salt: 13 },
];

const MOUNTAIN_LAYERS = [
  { parallax: 0.01, wave: 520, amp: 0.2, colorKey: 'mountainFar' as const, seed: 3, lift: 0 },
  { parallax: 0.03, wave: 300, amp: 0.12, colorKey: 'mountainMid' as const, seed: 7, lift: 2 },
  { parallax: 0.08, wave: 140, amp: 0.055, colorKey: 'hillNear' as const, seed: 9, lift: 4 },
];

/** True if x is inside an airport, where trees and fields give way to grass and buildings. */
function inAirport(x: number, margin: number): boolean {
  return gameConfig.world.runways.some((r) => x > r.threshold - margin && x < r.threshold + r.length + margin);
}

/** Sky, distant hills, clouds, farmland, trees and foreground details. */
export class Scenery {
  private cloudSprites: HTMLCanvasElement[] = [];
  private spritePalette: Palette | null = null;
  private readonly mountainNoise = MOUNTAIN_LAYERS.map((l) => new Noise1D(l.seed * 977));
  private readonly woods = new Noise1D(5151);

  private ensureSprites(p: Palette): void {
    if (this.spritePalette === p) return;
    this.spritePalette = p;
    this.cloudSprites = [];
    for (let v = 0; v < 6; v++) {
      const c = document.createElement('canvas');
      c.width = 384;
      c.height = 176;
      const g = c.getContext('2d')!;
      const rnd = mulberry32(100 + v);
      const puffs = 11 + Math.floor(rnd() * 7);
      const circles: { cx: number; cy: number; r: number }[] = [];
      for (let i = 0; i < puffs; i++) {
        const t = i / (puffs - 1);
        const cx = 50 + t * 284 + (rnd() - 0.5) * 30;
        const r = 30 + Math.sin(t * Math.PI) * (40 + rnd() * 26);
        const cy = 150 - r * 0.75 - rnd() * 14;
        circles.push({ cx, cy, r });
      }
      // Draw the whole cloud silhouette in light first so overlapping puffs merge seamlessly.
      g.fillStyle = p.cloudLight;
      for (const { cx, cy, r } of circles) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      // Apply smooth vertical shading and soft upper-puff volume inside the merged silhouette.
      g.globalCompositeOperation = 'source-atop';
      for (const { cx, cy, r } of circles) {
        const hl = g.createRadialGradient(cx - r * 0.25, cy - r * 0.35, r * 0.05, cx, cy, r);
        hl.addColorStop(0, 'rgba(255,255,255,0.22)');
        hl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = hl;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      const base = g.createLinearGradient(0, 70, 0, 176);
      base.addColorStop(0, 'rgba(0,0,0,0)');
      base.addColorStop(0.55, 'rgba(0,0,0,0)');
      base.addColorStop(1, p.cloudShade);
      g.fillStyle = base;
      g.fillRect(0, 0, 384, 176);
      g.globalCompositeOperation = 'source-over';
      this.cloudSprites.push(c);
    }
  }

  drawSky(ctx: Ctx, cam: Camera, p: Palette, altitude: number): void {
    const high = clamp(altitude / 2500, 0, 1);
    const grad = ctx.createLinearGradient(0, 0, 0, Math.max(cam.horizonY, 10));
    grad.addColorStop(0, high > 0.5 ? p.skyHigh : p.skyTop);
    grad.addColorStop(0.55, p.skyMid);
    grad.addColorStop(1, p.skyHorizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cam.width, cam.height);

    const sx = cam.width * p.sunX;
    const sy = Math.min(cam.horizonY - 10, cam.viewHeight * p.sunY);
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, cam.width * 0.35);
    glow.addColorStop(0, p.sunGlow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cam.width, cam.height);
    ctx.fillStyle = p.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(10, cam.width * 0.012), 0, Math.PI * 2);
    ctx.fill();
  }

  drawMountains(ctx: Ctx, cam: Camera, p: Palette): void {
    const scale = cam.viewHeight / 900;
    MOUNTAIN_LAYERS.forEach((layer, i) => {
      const noise = this.mountainNoise[i];
      const base = cam.horizonY + layer.lift;
      const offset = cam.x * layer.parallax;
      ctx.fillStyle = p[layer.colorKey];
      ctx.beginPath();
      ctx.moveTo(-10, cam.height);
      for (let sx = -10; sx <= cam.width + 10; sx += 6) {
        const u = (sx + offset) / layer.wave;
        const n = noise.fractal(u, 4) * 0.5 + 0.5;
        const h = (layer.amp * cam.viewHeight * (0.35 + n)) * scale * 1.1;
        ctx.lineTo(sx, base - h);
      }
      ctx.lineTo(cam.width + 10, cam.height);
      ctx.closePath();
      ctx.fill();
    });
    // Atmospheric haze settling on the horizon.
    const haze = ctx.createLinearGradient(0, cam.horizonY - cam.viewHeight * 0.12, 0, cam.horizonY + 4);
    haze.addColorStop(0, 'rgba(0,0,0,0)');
    haze.addColorStop(1, p.haze);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = haze;
    ctx.fillRect(0, cam.horizonY - cam.viewHeight * 0.12, cam.width, cam.viewHeight * 0.12 + 4);
    ctx.globalAlpha = 1;
  }

  /** Clouds at or behind (`front` false) or in front of (`front` true) the aircraft's plane. */
  drawClouds(ctx: Ctx, cam: Camera, p: Palette, front: boolean): void {
    this.ensureSprites(p);
    CLOUD_LAYERS.forEach((layer, li) => {
      if (front !== layer.z > 0) return;
      const [x0, x1] = cam.visibleXRange(layer.z, layer.w[1]);
      const i0 = Math.floor(x0 / layer.cell);
      const i1 = Math.ceil(x1 / layer.cell);
      if (i1 - i0 > 200) return;
      for (let i = i0; i <= i1; i++) {
        if (hash01(i, li * 31 + 1) > layer.density) continue;
        const x = (i + hash01(i, li * 31 + 2)) * layer.cell;
        const y = lerp(layer.y[0], layer.y[1], hash01(i, li * 31 + 3));
        const w = lerp(layer.w[0], layer.w[1], hash01(i, li * 31 + 4));
        const pr = cam.project(x, y, layer.z);
        const wpx = w * cam.ppm * pr.s;
        const hpx = wpx * 0.46;
        if (pr.sx + wpx / 2 < 0 || pr.sx - wpx / 2 > cam.width || pr.sy - hpx > cam.height || pr.sy + hpx < 0) continue;
        if (wpx < 2) continue;
        const sprite = this.cloudSprites[Math.floor(hash01(i, li * 31 + 5) * this.cloudSprites.length)];
        ctx.globalAlpha = layer.alpha;
        ctx.drawImage(sprite, pr.sx - wpx / 2, pr.sy - hpx, wpx, hpx);
      }
    });
    ctx.globalAlpha = 1;
  }

  drawGround(ctx: Ctx, cam: Camera, p: Palette): void {
    const top = cam.horizonY;
    const gl = cam.groundLineY;
    const grad = ctx.createLinearGradient(0, top, 0, Math.max(top + 1, cam.height));
    grad.addColorStop(0, p.haze);
    grad.addColorStop(clamp((gl - top) / Math.max(1, cam.height - top) * 0.3, 0.02, 0.6), p.grassFar);
    grad.addColorStop(1, p.grassNear);
    ctx.fillStyle = grad;
    ctx.fillRect(0, top, cam.width, cam.height - top);

    // Patchwork farmland receding to the horizon.
    for (const band of FIELD_BANDS) {
      const [x0, x1] = cam.visibleXRange(band.zFar, band.cell);
      const i0 = Math.floor(x0 / band.cell);
      const i1 = Math.ceil(x1 / band.cell);
      if (i1 - i0 > 300) continue;
      for (let i = i0; i <= i1; i++) {
        const h = hash01(i, band.salt);
        if (h < 0.25) continue;
        const color = p.fieldColors[Math.floor(hash01(i, band.salt + 50) * p.fieldColors.length)];
        const split = lerp(band.zNear, band.zFar, 0.3 + 0.4 * hash01(i, band.salt + 70));
        const zA = h > 0.62 ? split : band.zFar;
        const zB = h > 0.62 ? band.zNear : split;
        this.quad(ctx, cam, i * band.cell + 6, (i + 1) * band.cell - 6, zA, zB, color, 0.55);
      }
    }
    // Haze over the far fields.
    const haze = ctx.createLinearGradient(0, top, 0, top + (gl - top) * 0.35 + 30);
    haze.addColorStop(0, p.haze);
    haze.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = haze;
    ctx.fillRect(0, top, cam.width, (gl - top) * 0.35 + 30);
    ctx.globalAlpha = 1;
  }

  /** Tree lines behind the runway, far to near. */
  drawTrees(ctx: Ctx, cam: Camera, p: Palette): void {
    const rows = [-420, -330, -250, -180, -120, -75];
    for (const [ri, z] of rows.entries()) {
      const cell = 38;
      const [x0, x1] = cam.visibleXRange(z, 30);
      const i0 = Math.floor(x0 / cell);
      const i1 = Math.ceil(x1 / cell);
      if (i1 - i0 > 260) continue;
      for (let i = i0; i <= i1; i++) {
        const x = (i + hash01(i, 300 + ri)) * cell;
        // Low-frequency noise groups trees into woods and hedgerows with open fields between.
        const density = clamp(this.woods.fractal(x / 900 + ri * 3.1, 2) * 1.6 + 0.15, 0, 0.9);
        if (hash01(i, 200 + ri) > density) continue;
        if (inAirport(x, z > -280 ? 350 : 0)) continue;
        const zz = z + (hash01(i, 400 + ri) - 0.5) * 30;
        const height = 9 + hash01(i, 500 + ri) * 9;
        this.tree(ctx, cam, x, zz, height, ri % 2 ? p.tree : p.treeDark);
      }
    }
  }

  private tree(ctx: Ctx, cam: Camera, x: number, z: number, height: number, color: string): void {
    const base = cam.project(x, 0, z);
    const top = cam.project(x, height, z);
    const w = height * 0.38 * cam.ppm * base.s;
    if (base.sx < -w || base.sx > cam.width + w || w < 0.6) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(base.sx, lerp(base.sy, top.sy, 0.58), w, (base.sy - top.sy) * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(base.sx - w * 0.1, lerp(base.sy, top.sy, 0.3), w * 0.2, (base.sy - top.sy) * 0.3);
  }

  /** Fence posts and grass between the runway and the viewer: strong speed cues near the ground. */
  drawForeground(ctx: Ctx, cam: Camera, p: Palette): void {
    if (cam.ppm < 1.2) return;
    const zFence = 26;
    const [x0, x1] = cam.visibleXRange(zFence, 10);
    const spacing = 6;
    const i0 = Math.floor(x0 / spacing);
    const i1 = Math.ceil(x1 / spacing);
    if (i1 - i0 < 600) {
      ctx.strokeStyle = 'rgba(60,50,40,0.75)';
      ctx.lineWidth = Math.max(1, 0.12 * cam.ppm);
      const wireA = cam.project(x0, 1.3, zFence);
      const wireB = cam.project(x1, 1.3, zFence);
      ctx.beginPath();
      ctx.moveTo(wireA.sx, wireA.sy);
      ctx.lineTo(wireB.sx, wireB.sy);
      const wireC = cam.project(x0, 0.7, zFence);
      const wireD = cam.project(x1, 0.7, zFence);
      ctx.moveTo(wireC.sx, wireC.sy);
      ctx.lineTo(wireD.sx, wireD.sy);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, 0.18 * cam.ppm);
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        const b = cam.project(i * spacing, 0, zFence);
        const t = cam.project(i * spacing, 1.5, zFence);
        ctx.moveTo(b.sx, b.sy);
        ctx.lineTo(t.sx, t.sy);
      }
      ctx.stroke();
    }

    if (cam.ppm < 2.5) return;
    ctx.strokeStyle = p.tree;
    ctx.lineWidth = Math.max(1, 0.1 * cam.ppm);
    ctx.beginPath();
    for (const [ri, z] of [24, 31, 38, 45].entries()) {
      const cell = 2.2;
      const [a, b] = cam.visibleXRange(z, 2);
      const j0 = Math.floor(a / cell);
      const j1 = Math.ceil(b / cell);
      if (j1 - j0 > 900) continue;
      for (let j = j0; j <= j1; j++) {
        if (hash01(j, 600 + ri) > 0.5) continue;
        const x = (j + hash01(j, 700 + ri)) * cell;
        const h = 0.25 + hash01(j, 800 + ri) * 0.4;
        const base = cam.project(x, 0, z);
        const top = cam.project(x + 0.15, h, z);
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
      }
    }
    ctx.stroke();
  }

  quad(ctx: Ctx, cam: Camera, x0: number, x1: number, z0: number, z1: number, color: string, alpha = 1): void {
    const a = cam.project(x0, 0, z0);
    const b = cam.project(x1, 0, z0);
    const c = cam.project(x1, 0, z1);
    const d = cam.project(x0, 0, z1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(c.sx, c.sy);
    ctx.lineTo(d.sx, d.sy);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
