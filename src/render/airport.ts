import { gameConfig, type RunwayDef } from '../config/gameConfig';
import { clamp } from '../core/math';
import { hash01 } from '../core/random';
import { approachLights, PAPI_HEIGHT } from '../sim/approach';
import type { Camera } from './camera';
import type { Palette } from './palette';

type Ctx = CanvasRenderingContext2D;

const PAPI_X = gameConfig.world.aimingPointM;
const PAPI_Z = [-32, -40, -48, -56];

function quad(ctx: Ctx, cam: Camera, x0: number, x1: number, z0: number, z1: number, color: string, alpha = 1): void {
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

/** A box standing on the ground: front face at z, extending `depth` away from the viewer. */
function box(
  ctx: Ctx,
  cam: Camera,
  x0: number,
  x1: number,
  z: number,
  depth: number,
  h: number,
  front: string,
  shade: string,
  y0 = 0,
): void {
  const eyeY = cam.y + (cam.cy - cam.horizonY) / cam.ppm;
  const f0 = cam.project(x0, y0, z);
  const f1 = cam.project(x1, y0 + h, z);
  const b0 = cam.project(x0, y0 + h, z - depth);
  const b1 = cam.project(x1, y0 + h, z - depth);
  // Side face toward the camera.
  const sideX = x1 < cam.x ? x1 : x0 > cam.x ? x0 : null;
  if (sideX !== null) {
    const s0 = cam.project(sideX, y0, z);
    const s1 = cam.project(sideX, y0 + h, z);
    const s2 = cam.project(sideX, y0 + h, z - depth);
    const s3 = cam.project(sideX, y0, z - depth);
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(s0.sx, s0.sy);
    ctx.lineTo(s1.sx, s1.sy);
    ctx.lineTo(s2.sx, s2.sy);
    ctx.lineTo(s3.sx, s3.sy);
    ctx.fill();
  }
  if (y0 + h < eyeY) {
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(f0.sx, f1.sy);
    ctx.lineTo(f1.sx, f1.sy);
    ctx.lineTo(b1.sx, b1.sy);
    ctx.lineTo(b0.sx, b0.sy);
    ctx.fill();
  }
  ctx.fillStyle = front;
  ctx.fillRect(f0.sx, f1.sy, f1.sx - f0.sx, f0.sy - f1.sy);
}

function glow(ctx: Ctx, x: number, y: number, r: number, color: string, intensity: number): void {
  if (intensity <= 0.01) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = clamp(intensity, 0, 1);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

function lightDot(ctx: Ctx, cam: Camera, x: number, y: number, z: number, color: string, glowColor: string, lights: number, size = 0.35): void {
  const p = cam.project(x, y, z);
  if (p.sx < -30 || p.sx > cam.width + 30) return;
  const r = Math.max(1.1, size * cam.ppm * p.s);
  glow(ctx, p.sx, p.sy, r * 5, glowColor, 0.35 + lights * 0.65);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Text painted flat on the runway, reading along it. */
function groundText(ctx: Ctx, cam: Camera, text: string, x: number, z: number, size: number, color: string): void {
  const o = cam.project(x, 0, z);
  const ux = cam.project(x + 1, 0, z);
  const uz = cam.project(x, 0, z + 1);
  ctx.save();
  ctx.transform(ux.sx - o.sx, ux.sy - o.sy, uz.sx - o.sx, uz.sy - o.sy, o.sx, o.sy);
  ctx.transform(0, 1, -1, 0, 0, 0);
  ctx.fillStyle = color;
  ctx.font = `700 ${size}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export function runwayVisible(cam: Camera, r: RunwayDef): boolean {
  const [a, b] = cam.visibleXRange(-260, 200);
  return b > r.threshold - 1000 && a < r.threshold + r.length + 300;
}

/** Taxiways, apron and the runway with its markings. Everything flat on the ground. */
export function drawAirportGround(ctx: Ctx, cam: Camera, p: Palette, r: RunwayDef): void {
  const t = r.threshold;
  const L = r.length;
  const half = r.width / 2;

  quad(ctx, cam, t + 650, t + 1550, -235, -112, p.shoulder, 0.9);
  quad(ctx, cam, t + 150, t + L - 150, -112, -89, p.asphaltLight);
  for (const cx of [t + 300, t + L / 2, t + L - 300]) quad(ctx, cam, cx - 12, cx + 12, -89, -half, p.asphaltLight);
  quad(ctx, cam, t + 150, t + L - 150, -101, -100, '#d8b33a', 0.8);

  quad(ctx, cam, t - 60, t + L + 60, -half - 4, half + 4, p.shoulder);
  quad(ctx, cam, t, t + L, -half, half, p.asphalt);
  // Longitudinal paving strips, transverse seams and rubber where the
  // mains spin up. Anchor texture to the pavement as the camera tracks.
  const [left, right] = cam.visibleXRange(-half, 25);
  for (let z = -half; z < half; z += 3.75) {
    quad(ctx, cam, t, t + L, z, z + 3.75, p.asphaltLight, 0.12 + hash01(z * 4, 18) * 0.38);
    quad(ctx, cam, t, t + L, z, z + 0.12, '#151822', 0.26);
  }
  for (let x = t + Math.max(0, Math.floor((left - t) / 18)) * 18; x < Math.min(t + L, right); x += 18) {
    quad(ctx, cam, x, x + 0.07, -half, half, '#14141b', 0.28);
    for (let i = 0; i < 18; i++) {
      const z = (hash01(x, i) - 0.5) * r.width;
      const a = x + hash01(x, i + 40) * 14;
      quad(ctx, cam, a, a + hash01(x, i + 78) * 5, z, z + 0.22, p.marking, 0.05);
    }
  }
  for (let x = t; x < t + L; x += 200) {
    if (hash01(x, 9) > 0.5) quad(ctx, cam, x, x + 200, -half, half, p.asphaltLight, 0.35);
  }
  for (let i = 0; i < 80; i++) {
    const x0 = t + 220 + hash01(i, 21) * 420;
    if (x0 > right || x0 + 130 < left) continue;
    const len = 15 + hash01(i, 22) * 95;
    const zc = (hash01(i, 23) > 0.5 ? 1 : -1) * (2 + hash01(i, 24) * 5);
    quad(ctx, cam, x0, x0 + len, zc - 0.16, zc + 0.16, '#15161a', 0.24);
  }

  const mark = p.marking;
  quad(ctx, cam, t, t + L, -half, -half + 0.9, mark);
  quad(ctx, cam, t, t + L, half - 0.9, half, mark);
  for (const end of [t + 6, t + L - 36]) {
    for (let i = 0; i < 6; i++) {
      const z0 = 2.4 + i * 3.4;
      quad(ctx, cam, end, end + 30, z0, z0 + 1.8, mark);
      quad(ctx, cam, end, end + 30, -z0 - 1.8, -z0, mark);
    }
  }
  quad(ctx, cam, t - 0.5, t + 1.2, -half, half, mark);
  groundText(ctx, cam, r.designator, t + 58, 0, 14, mark);

  for (let x = t + 90; x < t + L - 90; x += 50) quad(ctx, cam, x, x + 30, -0.45, 0.45, mark);
  quad(ctx, cam, t + 300, t + 345, 9, 15, mark);
  quad(ctx, cam, t + 300, t + 345, -15, -9, mark);
  const tdz: [number, number][] = [
    [150, 3],
    [450, 2],
    [600, 2],
    [750, 1],
    [900, 1],
  ];
  for (const [pos, bars] of tdz) {
    for (let j = 0; j < bars; j++) {
      const z0 = 6 + j * 3.2;
      quad(ctx, cam, t + pos, t + pos + 22.5, z0, z0 + 1.8, mark);
      quad(ctx, cam, t + pos, t + pos + 22.5, -z0 - 1.8, -z0, mark);
    }
  }
}

/** Hangars, terminal and tower behind the taxiway. */
export function drawAirportBuildings(ctx: Ctx, cam: Camera, p: Palette, r: RunwayDef): void {
  const t = r.threshold;
  box(ctx, cam, t + 260, t + 380, -175, 60, 16, p.building, p.buildingShade);
  box(ctx, cam, t + 400, t + 520, -175, 60, 16, p.building, p.buildingShade);
  for (const hx of [t + 260, t + 400]) {
    const a = cam.project(hx + 12, 0, -175);
    const b = cam.project(hx + 108, 12, -175);
    if (a.sx > cam.width || b.sx < 0) continue;
    const w = b.sx - a.sx, h = a.sy - b.sy;
    const door = ctx.createLinearGradient(0, b.sy, 0, a.sy);
    door.addColorStop(0, p.asphalt);
    door.addColorStop(0.28, p.buildingShade);
    door.addColorStop(1, p.building);
    ctx.fillStyle = door;
    ctx.fillRect(a.sx, b.sy, w, h);
    for (let i = 0; i < 32; i++) {
      const x = a.sx + i * w / 32;
      ctx.fillStyle = p.glass;
      ctx.fillRect(x + 1, b.sy + h * 0.45, w / 32 - 2, h * 0.18);
      ctx.fillStyle = i % 4 ? 'rgba(17,29,46,0.18)' : p.buildingShade;
      ctx.fillRect(x, b.sy, Math.max(0.7, w / 350), h);
    }
    ctx.fillStyle = p.asphalt;
    ctx.fillRect(a.sx - w / 8, b.sy - h / 3, w * 1.25, h * 0.06);
    ctx.fillStyle = p.glass;
    ctx.fillRect(a.sx - w * 0.09, b.sy + h * 0.77, w * 0.02, h * 0.23);
  }
  // Terminal: three pavilions with glass curtain walls, mullions and a roof cap.
  for (const [a, b, h] of [
    [760, 940, 13],
    [950, 1130, 16],
    [1140, 1320, 13],
  ] as const) {
    box(ctx, cam, t + a, t + b, -240, 70, h, p.building, p.buildingShade);
    const g0 = cam.project(t + a + 8, 3, -240);
    const g1 = cam.project(t + b - 8, h - 3, -240);
    ctx.fillStyle = p.glass;
    ctx.fillRect(g0.sx, g1.sy, g1.sx - g0.sx, g0.sy - g1.sy);
    const cap0 = cam.project(t + a - 2, h, -240);
    const cap1 = cam.project(t + b + 2, h + 1.2, -240);
    ctx.fillStyle = p.buildingShade;
    ctx.fillRect(cap0.sx, cap1.sy, cap1.sx - cap0.sx, cap0.sy - cap1.sy);
    const step = 12 * cam.ppm * g0.s;
    if (step > 4) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let sx = g0.sx + step; sx < g1.sx; sx += step) {
        ctx.moveTo(sx, g1.sy);
        ctx.lineTo(sx, g0.sy);
      }
      const mid = (g0.sy + g1.sy) / 2;
      ctx.moveTo(g0.sx, mid);
      ctx.lineTo(g1.sx, mid);
      ctx.stroke();
    }
  }
  box(ctx, cam, t + 1445, t + 1452, -200, 7, 30, p.building, p.buildingShade);
  box(ctx, cam, t + 1440, t + 1457, -198, 11, 5, p.glass, p.buildingShade, 30);
  box(ctx, cam, t + 1439, t + 1458, -197, 13, 1, p.buildingShade, p.buildingShade, 35);
}

/** Runway, approach and PAPI lights, glowing more as the light fades. */
export function drawAirportLights(
  ctx: Ctx,
  cam: Camera,
  p: Palette,
  r: RunwayDef,
  time: number,
  eye: { x: number; y: number },
): void {
  const t = r.threshold;
  const L = r.length;
  const lights = p.lights;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const edge = 'rgba(255,236,190,1)';
  for (let x = t; x <= t + L; x += 60) {
    lightDot(ctx, cam, x, 0.4, -r.width / 2 - 1, edge, 'rgba(255,220,150,0.6)', lights, 0.25);
    lightDot(ctx, cam, x, 0.4, r.width / 2 + 1, edge, 'rgba(255,220,150,0.6)', lights, 0.25);
  }
  // Recessed runway centreline lamps. The final stretch changes to red.
  const [left, right] = cam.visibleXRange(0, 10);
  for (let i = Math.max(1, Math.ceil((left - t) / 15)); i * 15 < Math.min(L, right - t); i++) {
    const remaining = L - i * 15;
    const red = remaining < 300 || (remaining < 900 && i % 2 === 0);
    const color = red ? '#ff4844' : '#fff2ce';
    lightDot(ctx, cam, t + i * 15, 0.04, 0, color, color, lights, 0.115);
  }
  for (let z = -21; z <= 21; z += 3) {
    lightDot(ctx, cam, t - 2, 0.3, z, '#9dffb0', 'rgba(80,255,130,0.55)', lights, 0.25);
    lightDot(ctx, cam, t + L + 2, 0.3, z, '#ff8a8a', 'rgba(255,60,60,0.55)', lights, 0.25);
  }
  // Approach lighting with the sequenced flasher ("rabbit") running toward the runway.
  const bars = 15;
  const rabbit = bars - 1 - (Math.floor(time * 2 * bars) % bars);
  for (let k = 1; k <= bars; k++) {
    const x = t - k * 60;
    const y = 0.8 + k * 0.08;
    const width = k === 5 ? 15 : 3;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#635953';
    for (let z = -width; z <= width; z += 3) {
      const pole = cam.project(x, y, z);
      const ground = cam.project(x, 0, z);
      ctx.fillRect(pole.sx, pole.sy, Math.max(1, 0.1 * cam.ppm), ground.sy - pole.sy);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let z = -width; z <= width; z += 1.5) lightDot(ctx, cam, x, y, z, '#fff6dc', 'rgba(255,240,200,0.5)', lights, 0.22);
    if (k - 1 === rabbit) {
      const pr = cam.project(x, y, 0);
      glow(ctx, pr.sx, pr.sy, Math.max(10, 3 * cam.ppm * pr.s), 'rgba(255,255,255,0.95)', 0.5 + lights * 0.5);
    }
  }
  ctx.restore();

  // PAPI: four units, white above each unit's angle, red below.
  const papi = approachLights(eye.x - t, eye.y).white;
  const px = t + PAPI_X;
  for (let i = 0; i < 4; i++) {
    const base = cam.project(px, 0, PAPI_Z[i]);
    const top = cam.project(px + 1.5, 1.2, PAPI_Z[i]);
    ctx.fillStyle = '#2b2f36';
    ctx.fillRect(base.sx, top.sy, top.sx - base.sx, base.sy - top.sy);
    const lp = cam.project(px, PAPI_HEIGHT, PAPI_Z[i]);
    const white = papi[i];
    const r0 = Math.max(1.8, 0.5 * cam.ppm * lp.s);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, lp.sx, lp.sy, r0 * 7, white ? 'rgba(255,255,255,0.9)' : 'rgba(255,40,40,0.9)', 0.6 + lights * 0.4);
    ctx.restore();
    ctx.fillStyle = white ? '#ffffff' : '#ff3b3b';
    ctx.beginPath();
    ctx.arc(lp.sx, lp.sy, r0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Windsock: points downwind, stiffens with wind speed and flutters in gusts. */
export function drawWindsock(ctx: Ctx, cam: Camera, r: RunwayDef, headwindKt: number, time: number): void {
  const x = r.threshold + 160;
  const z = -40;
  const base = cam.project(x, 0, z);
  const top = cam.project(x, 6, z);
  if (base.sx < -50 || base.sx > cam.width + 50) return;
  const scale = cam.ppm * base.s;
  ctx.strokeStyle = '#d9d9d9';
  ctx.lineWidth = Math.max(1, 0.15 * scale);
  ctx.beginPath();
  ctx.moveTo(base.sx, base.sy);
  ctx.lineTo(top.sx, top.sy);
  ctx.stroke();

  const strength = clamp(Math.abs(headwindKt) / 15, 0, 1);
  const dir = headwindKt >= 0 ? -1 : 1;
  const droop = (1 - strength) * 1.25 + Math.sin(time * 6) * 0.06 * (0.3 + strength);
  const len = 3.6 * scale;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * len;
    const a1 = ((i + 1) / segs) * len;
    const r0 = (0.45 - 0.2 * (i / segs)) * scale;
    const r1 = (0.45 - 0.2 * ((i + 1) / segs)) * scale;
    const cosD = Math.cos(droop);
    const sinD = Math.sin(droop);
    const p0x = top.sx + dir * a0 * cosD;
    const p0y = top.sy + a0 * sinD;
    const p1x = top.sx + dir * a1 * cosD;
    const p1y = top.sy + a1 * sinD;
    ctx.fillStyle = i % 2 ? '#f5f5f5' : '#ff5a1f';
    ctx.beginPath();
    ctx.moveTo(p0x - sinD * r0 * dir, p0y - cosD * r0);
    ctx.lineTo(p1x - sinD * r1 * dir, p1y - cosD * r1);
    ctx.lineTo(p1x + sinD * r1 * dir, p1y + cosD * r1);
    ctx.lineTo(p0x + sinD * r0 * dir, p0y + cosD * r0);
    ctx.closePath();
    ctx.fill();
  }
}
