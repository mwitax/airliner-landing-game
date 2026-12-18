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
  { z: -3500, cell: 1500, density: 0.65, y: [900, 2600], w: [1900, 4400], alpha: 0.67 },
  { z: -1200, cell: 750, density: 0.5, y: [500, 1800], w: [720, 1520], alpha: 0.77 },
  { z: -300, cell: 480, density: 0.35, y: [260, 1300], w: [340, 780], alpha: 0.78 },
  { z: -10500, cell: 2110, density: 0.84, y: [800, 2630], w: [1500, 4600], alpha: 0.55 },
  { z: -6100, cell: 1800, density: 0.65, y: [440, 1410], w: [1300, 2600], alpha: 0.65 },
  { z: 30, cell: 950, density: 0.22, y: [200, 1100], w: [120, 260], alpha: 0.25 },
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
  private cloudSprites: { c: HTMLCanvasElement; density: Float32Array }[] = [];
  private spritePalette: Palette | null = null;
  private readonly mountainNoise = MOUNTAIN_LAYERS.map((l) => new Noise1D(l.seed * 977));
  private readonly woods = new Noise1D(5151);

  // Build soft cloud banks once. Turbulent edges and internal shading use
  // the same density field, so they stay attached as the camera zooms.
  private ensureSprites(p: Palette): void {
    if (this.spritePalette === p) return;
    this.spritePalette = p;
    const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const light = rgb(p.cloudLight);
    const shade = rgb(p.cloudShade);
    if (!this.cloudSprites.length) {
      for (let v = 0; v < 7; v++) {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 144;
        const rnd = mulberry32(404 + v);
        const grid = Float32Array.from({ length: 256 * 256 }, rnd);
        const noise = (x: number, y: number) => {
          const i = (x | 0) + ((y | 0) << 8);
          const u = x % 1, w = y % 1;
          return lerp(lerp(grid[i], grid[i+1], u), lerp(grid[i+256], grid[i+257], u), w);
        };
        const density = new Float32Array(c.width * c.height);
        const peak = 0.25 + rnd() * 0.5;
        for (let x = 0; x < c.width; x++) {
          const u = x / c.width;
          const h = Math.sin(u * Math.PI) * (0.26 + 0.55 * Math.exp(-35 * (u - peak) ** 2));
          for (let y = 0; y < c.height; y++) {
            const v = y / c.height;
            const dy = v - 0.76;
            let d = h - Math.abs(dy) * (dy > 0 ? 4.8 : 1);
            for (let k = 1; k <= 32; k *= 2) {
              d += (noise(5 * u * k, 2.4 * v * k) - 0.51) * 0.84 / k ** 0.76;
            }
            density[y * c.width + x] = d * Math.min(1, u * 8, (1-u) * 8, v * 7, (1-v) * 10);
          }
        }
        this.cloudSprites.push({ c, density });
      }
    }
    for (const { c, density } of this.cloudSprites) {
      const g = c.getContext('2d')!;
      const img = g.createImageData(c.width, c.height);
      for (let i = 0; i < density.length; i++) {
        const d = density[i];
        if (d <= 0) continue;
        const top = density[i - c.width * 6 + 5] ?? 0;
        const sunward = clamp(0.98 - top * 1.3 + (d - top) * 1.8, 0, 1);
        for (let k = 0; k < 3; k++) img.data[i * 4 + k] = lerp(shade[k], light[k], sunward);
        img.data[i * 4 + 3] = 255 * clamp(d * 3.4, 0, 1);
      }
      g.putImageData(img, 0, 0);
    }
  }

  drawSky(ctx: Ctx, cam: Camera, p: Palette, altitude: number): void {
    const high = clamp(altitude / 2500, 0, 1);
    const grad = ctx.createLinearGradient(0, 0, 0, Math.max(cam.horizonY, 10));
    grad.addColorStop(0, high > 0.5 ? p.skyHigh : p.skyTop);
    grad.addColorStop(0.47, p.skyMid);
    grad.addColorStop(0.84, p.skyHorizon);
    grad.addColorStop(1, p.skyHorizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cam.width, cam.height);

    const sx = cam.width * p.sunX;
    const sy = cam.horizonY * p.sunY;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, cam.width * 0.35);
    glow.addColorStop(0, p.sunGlow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cam.width, cam.height);
    const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, cam.width * 0.135);
    halo.addColorStop(0, p.sun);
    halo.addColorStop(0.26, p.sunGlow);
    halo.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, cam.width, cam.height);
    ctx.fillStyle = p.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(12, Math.min(cam.width * 0.024, cam.height * 0.049)), 0, Math.PI * 2);
    ctx.fill();
  }

  drawMountains(ctx: Ctx, cam: Camera, p: Palette): void {
    const scale = Math.min(cam.horizonY * 1.6, cam.viewHeight);
    MOUNTAIN_LAYERS.forEach((layer, i) => {
      const noise = this.mountainNoise[i];
      const base = cam.horizonY + layer.lift;
      const offset = cam.x * layer.parallax;
      ctx.fillStyle = p[layer.colorKey];
      ctx.beginPath();
      ctx.moveTo(-10, cam.height);
      for (let sx = -10; sx <= cam.width + 10; sx += 3) {
        const u = (sx + offset) / layer.wave;
        const n = noise.fractal(u, 7) * 0.72 + 0.46 + noise.fractal(u * 8, 5) * 0.16;
        const h = layer.amp * scale * (0.21 + n);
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
        const hpx = wpx * (0.12 + hash01(i, li * 31 + 6) * 0.16);
        if (pr.sx + wpx / 2 < 0 || pr.sx - wpx / 2 > cam.width || pr.sy - hpx > cam.height || pr.sy + hpx < 0) continue;
        if (wpx < 2) continue;
        const sprite = this.cloudSprites[Math.floor(hash01(i, li * 31 + 5) * this.cloudSprites.length)];
        ctx.globalAlpha = layer.alpha;
        ctx.drawImage(sprite.c, pr.sx - wpx / 2, pr.sy - hpx, wpx, hpx);
      }
    });
    ctx.globalAlpha = 1;
  }

  /** Distant shoreline and a band of water between the hills and the fields. */
  private drawBay(ctx: Ctx, cam: Camera, p: Palette): void {
    const top = cam.horizonY;
    const depth = Math.min(cam.height - top + 80, (cam.groundLineY - top) * 0.087);
    const base = top + depth;
    const sx = p.sunX * cam.width;
    const water = ctx.createLinearGradient(0, top, 0, base);
    water.addColorStop(0, p.haze);
    water.addColorStop(0.28, p.mountainFar);
    water.addColorStop(1, p.mountainMid);
    ctx.fillStyle = water;
    ctx.fillRect(0, top - 1, cam.width, depth + 1);
    const glint = ctx.createLinearGradient(sx - 0.32 * cam.width, 0, sx + 0.32 * cam.width, 0);
    glint.addColorStop(0, 'rgba(255,220,160,0)');
    glint.addColorStop(0.5, p.sunGlow);
    glint.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = glint;
    ctx.fillRect(0, top, cam.width, depth);
    ctx.fillStyle = p.sun;
    for (let i = 0; i < 850; i++) {
      const t = hash01(i, 81);
      const x = hash01(i, 82) * cam.width;
      const bright = Math.max(0, 1 - Math.abs(x - sx) / (30 + t * cam.width * 0.18));
      ctx.globalAlpha = (0.18 + bright * 0.82) * hash01(i, 83);
      ctx.fillRect(x, top + depth * t, 2 + hash01(i, 84) * (6 + t * 20), 0.6 + t);
    }
    ctx.globalAlpha = 1;
    // Low-rise coastal town. Scroll the silhouette more slowly than the near trees.
    const offset = cam.x * 0.07;
    for (let i = Math.floor(offset / 7) - 2; i * 7 < offset + cam.width; i++) {
      const x = i * 7 - offset;
      const town = this.woods.sample(i / 26) * 0.6 + 0.4;
      const h = 2 + Math.max(0, town) * (6 + hash01(i, 8) ** 3 * 26) * cam.viewHeight / 650;
      const w = 5 + hash01(i, 60) * 8;
      ctx.fillStyle = p.hillNear;
      ctx.fillRect(x, top - h, w, h + 1);
      ctx.fillStyle = p.mountainMid;
      ctx.fillRect(x + w * 0.7, top - h, w * 0.3, h);
      if (p.lights > 0.3 && h > 5) {
        ctx.fillStyle = p.sun;
        ctx.globalAlpha = p.lights * 0.9;
        for (let j = 3; j < h; j += 4) {
          if (hash01(i, j) < 0.55) ctx.fillRect(x + 1, top - j, 2, 1);
        }
        ctx.globalAlpha = 1;
      }
    }
    if (base > cam.height + 60) return;
    ctx.fillStyle = p.treeDark;
    ctx.beginPath();
    ctx.moveTo(0, base + 3);
    for (let x = 0; x <= cam.width + 4; x += 4) {
      const u = x + cam.x * 0.15;
      ctx.lineTo(x, base - 5 - 6 * this.woods.fractal(u / 75, 4) - 2 * this.woods.sample(u / 4));
    }
    ctx.lineTo(cam.width, base + 3);
    ctx.fill();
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
    this.drawBay(ctx, cam, p);
  }

  /** Tree lines behind the runway, far to near. */
  drawTrees(ctx: Ctx, cam: Camera, p: Palette): void {
    const rows = [-420, -330, -250, -180, -120, -75];
    for (const [ri, z] of rows.entries()) {
      const cell = 17;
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
    const w = height * 0.48 * cam.ppm * base.s;
    if (base.sx < -w || base.sx > cam.width + w || w < 0.6) return;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.21;
    ctx.beginPath();
    ctx.ellipse(base.sx - w * 0.6, base.sy, w * 1.4, w * 0.19, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    const cy = lerp(base.sy, top.sy, 0.57);
    ctx.arc(base.sx, cy, w * 0.65, 0, 2 * Math.PI);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      const r = w * (0.38 + 0.27 * hash01(x, k));
      const cx = base.sx + Math.cos(a) * w * 0.53;
      ctx.moveTo(cx + r, cy + Math.sin(a) * w * 0.6);
      ctx.arc(cx, cy + Math.sin(a) * w * 0.6, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,234,166,0.12)';
    ctx.beginPath();
    ctx.arc(base.sx + w * 0.35, cy - w * 0.35, w * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(base.sx - w * 0.1, lerp(base.sy, top.sy, 0.3), w * 0.2, (base.sy - top.sy) * 0.3);
  }

  /** Fence posts and grass between the runway and the viewer: strong speed cues near the ground. */
  drawForeground(ctx: Ctx, cam: Camera, p: Palette): void {
    if (cam.ppm < 1.2) return;
    const zFence = 43;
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
