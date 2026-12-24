import type { RunwayDef } from '../config/gameConfig';
import { physicsConfig } from '../config/physicsConfig';
import { clamp, formatThousands, FPM, FT, KT, NM, RAD } from '../core/math';
import type { Warning } from '../game/callouts';
import type { GhostData } from '../game/replay';
import { flapParams } from '../sim/aero';
import { glideRateFpm } from '../sim/approach';
import { leverTargetN } from '../sim/engine';
import type { AircraftView } from '../sim/view';

type Ctx = CanvasRenderingContext2D;

export const UI = {
  panelHeight: 182,
  bg: 'rgba(8,18,33,0.94)',
  bgSolid: '#0a111d',
  line: 'rgba(150,180,220,0.22)',
  text: '#e7f0ff',
  dim: '#a1b6cf',
  cyan: '#5ee1ff',
  green: '#59f28b',
  amber: '#ffc23d',
  red: '#ff4d5a',
  magenta: '#ff6bd6',
  white: '#ffffff',
  mono: '"JetBrains Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
  sans: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
};

export interface HudData {
  view: AircraftView;
  vrefKt: number;
  stallKt: number;
  maxKt: number;
  runway: RunwayDef;
  distToThreshold: number;
  headwindKt: number;
  papi: boolean[] | null;
  gsDevDeg: number | null;
  simRate: number;
  warnings: Warning[];
  callout: { text: string; age: number } | null;
  trim: number;
  thrustFrac: number;
  /** Predicted airspeed change over the next 10 seconds, knots. */
  speedTrendKt: number;
  vsd: {
    runways: RunwayDef[];
    aimX: number;
    glideDeg: number;
    ghost: GhostData | null;
    destination: RunwayDef;
  };
  modeLabel: string;
  time: number;
}

const font = (size: number, weight = 600, family = UI.mono) => `${weight} ${size}px ${family}`;

function text(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 600, family = UI.mono): void {
  ctx.font = font(size, weight, family);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function label(ctx: Ctx, s: string, x: number, y: number): void {
  text(ctx, s, x, y, 10, UI.dim, 'left', 700, UI.sans);
}

// ---- Speed tape -------------------------------------------------------------

function speedTape(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const v = d.view;
  const kt = v.airspeed / KT;
  const pxPerKt = 3.2;
  const cy = y + h / 2;
  roundRect(ctx, x, y, w, h, 8, 'rgba(255,255,255,0.03)', UI.line);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const yOf = (s: number) => cy - (s - kt) * pxPerKt;
  // Stall (red) and low-speed (amber) bands, overspeed band.
  ctx.fillStyle = 'rgba(255,77,90,0.85)';
  ctx.fillRect(x + w - 8, yOf(d.stallKt), 6, h);
  ctx.fillStyle = 'rgba(255,194,61,0.85)';
  ctx.fillRect(x + w - 8, yOf(d.stallKt * 1.13), 6, yOf(d.stallKt) - yOf(d.stallKt * 1.13));
  ctx.fillStyle = 'rgba(255,77,90,0.85)';
  ctx.fillRect(x + w - 8, y - 10, 6, yOf(d.maxKt) - y + 10);

  ctx.strokeStyle = UI.dim;
  ctx.lineWidth = 1;
  const lo = Math.floor((kt - h / 2 / pxPerKt) / 5) * 5;
  const hi = kt + h / 2 / pxPerKt;
  ctx.beginPath();
  for (let s = Math.max(0, lo); s <= hi; s += 5) {
    const yy = yOf(s);
    const major = s % 10 === 0;
    ctx.moveTo(x + w - 10 - (major ? 10 : 5), yy);
    ctx.lineTo(x + w - 10, yy);
    if (major && s % 20 === 0) text(ctx, String(s), x + w - 24, yy, 12, UI.text, 'right');
  }
  ctx.stroke();

  // Vref bug.
  const yr = yOf(d.vrefKt);
  ctx.fillStyle = UI.magenta;
  ctx.beginPath();
  ctx.moveTo(x + w - 2, yr);
  ctx.lineTo(x + w + 6, yr - 6);
  ctx.lineTo(x + w + 6, yr + 6);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'REF', x + 6, yr, 9, UI.magenta, 'left', 700);
  ctx.restore();

  // Speed trend: where the speed will be in 10 seconds.
  if (Math.abs(d.speedTrendKt) > 1) {
    const ty = clamp(cy - d.speedTrendKt * pxPerKt, y + 4, y + h - 4);
    ctx.strokeStyle = UI.green;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w - 14, cy);
    ctx.lineTo(x + w - 14, ty);
    ctx.stroke();
  }

  // Readout box.
  const airborne = !v.legContact.some(Boolean);
  const color = (airborne && kt < d.stallKt * 1.05) || kt > d.maxKt ? UI.red : UI.white;
  roundRect(ctx, x + 2, cy - 15, w - 14, 30, 5, UI.bgSolid, color);
  text(ctx, String(Math.round(kt)), x + w - 18, cy + 1, 19, color, 'right', 700);
  label(ctx, 'IAS KT', x + 4, y - 9);
  if (d.papi) text(ctx, `REF ${Math.round(d.vrefKt)}`, x + w / 2, y + h + 12, 12, UI.magenta, 'center');
}

// ---- Attitude indicator -----------------------------------------------------

function attitude(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const v = d.view;
  const pitchDeg = v.pitch * RAD;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const pxPerDeg = 4.6;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.clip();
  const horizonY = cy + pitchDeg * pxPerDeg;
  const sky = ctx.createLinearGradient(0, y, 0, horizonY);
  sky.addColorStop(0, '#1d5fb8');
  sky.addColorStop(1, '#4b8fe0');
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, Math.max(0, horizonY - y));
  const gnd = ctx.createLinearGradient(0, horizonY, 0, y + h);
  gnd.addColorStop(0, '#8a5a2b');
  gnd.addColorStop(1, '#5a3818');
  ctx.fillStyle = gnd;
  ctx.fillRect(x, horizonY, w, Math.max(0, y + h - horizonY));
  ctx.strokeStyle = UI.white;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, horizonY);
  ctx.lineTo(x + w, horizonY);
  ctx.stroke();

  // Pitch ladder.
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  for (let p = -30; p <= 30; p += 2.5) {
    if (p === 0) continue;
    const yy = horizonY - p * pxPerDeg;
    if (yy < y - 10 || yy > y + h + 10) continue;
    const half = p % 10 === 0 ? 26 : p % 5 === 0 ? 16 : 7;
    ctx.moveTo(cx - half, yy);
    ctx.lineTo(cx + half, yy);
    if (p % 10 === 0) {
      text(ctx, String(Math.abs(p)), cx - half - 12, yy, 10, UI.white, 'center');
      text(ctx, String(Math.abs(p)), cx + half + 12, yy, 10, UI.white, 'center');
    }
  }
  ctx.stroke();

  // Tailstrike limit marker near the ground.
  if (v.radioAlt < 15) {
    const limit = 9.5;
    const yy = horizonY - limit * pxPerDeg;
    ctx.strokeStyle = UI.red;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 34, yy);
    ctx.lineTo(cx - 20, yy);
    ctx.moveTo(cx + 20, yy);
    ctx.lineTo(cx + 34, yy);
    ctx.stroke();
  }

  // Flight path vector: where the aircraft is actually going.
  const fpa = Math.atan2(v.vy, Math.max(1, Math.abs(v.vx))) * RAD;
  const fpvY = cy - (fpa - pitchDeg) * pxPerDeg;
  ctx.strokeStyle = UI.green;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, fpvY, 6, 0, Math.PI * 2);
  ctx.moveTo(cx - 18, fpvY);
  ctx.lineTo(cx - 6, fpvY);
  ctx.moveTo(cx + 6, fpvY);
  ctx.lineTo(cx + 18, fpvY);
  ctx.moveTo(cx, fpvY - 6);
  ctx.lineTo(cx, fpvY - 12);
  ctx.stroke();

  // Glide slope reference line at -3°.
  const gsY = cy - (-d.vsd.glideDeg - pitchDeg) * pxPerDeg;
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255,107,214,0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 8, gsY);
  ctx.lineTo(x + w - 8, gsY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Fixed aircraft symbol.
  ctx.strokeStyle = '#0a0a0a';
  ctx.fillStyle = '#ffd23a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(cx - 40, cy - 2.5, 26, 5);
  ctx.rect(cx + 14, cy - 2.5, 26, 5);
  ctx.rect(cx - 3, cy - 3, 6, 6);
  ctx.fill();
  ctx.stroke();

  // AoA bar on the right edge.
  const stallA = flapParams(v.flapsPos).stallAlpha * RAD;
  const aoa = v.alpha * RAD;
  const barX = x + w - 14;
  const barTop = y + 12;
  const barH = h - 24;
  const aY = (a: number) => barTop + barH - clamp((a + 5) / 25, 0, 1) * barH;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(barX - 1, barTop, 8, barH);
  ctx.fillStyle = 'rgba(89,242,139,0.7)';
  ctx.fillRect(barX, aY(stallA - 4), 6, aY(-5) - aY(stallA - 4));
  ctx.fillStyle = 'rgba(255,194,61,0.85)';
  ctx.fillRect(barX, aY(stallA - 2), 6, aY(stallA - 4) - aY(stallA - 2));
  ctx.fillStyle = 'rgba(255,77,90,0.9)';
  ctx.fillRect(barX, aY(20), 6, aY(stallA - 2) - aY(20));
  ctx.fillStyle = UI.white;
  ctx.beginPath();
  ctx.moveTo(barX - 2, aY(aoa));
  ctx.lineTo(barX - 9, aY(aoa) - 5);
  ctx.lineTo(barX - 9, aY(aoa) + 5);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.clip();
  ctx.fillStyle = 'rgba(5,9,16,0.7)';
  ctx.fillRect(x, y + h - 20, w, 20);
  ctx.restore();
  roundRect(ctx, x, y, w, h, 10, 'rgba(0,0,0,0)', UI.line);
  const aoaColor = aoa > stallA - 2 ? UI.red : aoa > stallA - 4 ? UI.amber : UI.text;
  text(ctx, `PITCH ${pitchDeg >= 0 ? '+' : ''}${pitchDeg.toFixed(1)}°`, x + 8, y + h - 10, 10, UI.text, 'left', 700);
  text(ctx, `AOA ${aoa.toFixed(1)}°`, x + w - 22, y + h - 10, 10, aoaColor, 'right', 700);
}

// ---- Altitude tape and VSI --------------------------------------------------

function altitudeTape(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const v = d.view;
  const ft = v.radioAlt / FT;
  const scale = ft < 1500 ? 0.3 : 0.12;
  const cy = y + h / 2;
  roundRect(ctx, x, y, w, h, 8, 'rgba(255,255,255,0.03)', UI.line);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const yOf = (a: number) => cy - (a - ft) * scale;
  const step = scale > 0.2 ? 20 : 100;
  const labelEvery = scale > 0.2 ? 100 : 500;
  const lo = Math.floor((ft - h / 2 / scale) / step) * step;
  const hi = ft + h / 2 / scale;
  ctx.strokeStyle = UI.dim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let a = lo; a <= hi; a += step) {
    const yy = yOf(a);
    const major = a % labelEvery === 0;
    ctx.moveTo(x, yy);
    ctx.lineTo(x + (major ? 12 : 6), yy);
    if (major) text(ctx, String(a), x + 16, yy, 11, UI.text);
  }
  ctx.stroke();
  // Ground (runway elevation).
  const g = yOf(0);
  if (g < y + h) {
    ctx.fillStyle = 'rgba(255,194,61,0.25)';
    ctx.fillRect(x, g, w, y + h - g);
    ctx.strokeStyle = UI.amber;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, g);
    ctx.lineTo(x + w, g);
    ctx.stroke();
  }
  ctx.restore();
  roundRect(ctx, x + 4, cy - 15, w - 8, 30, 5, UI.bgSolid, UI.white);
  text(ctx, String(Math.round(ft / 10) * 10), x + w - 10, cy + 1, 17, UI.white, 'right', 700);
  label(ctx, 'ALT FT', x + 2, y - 9);

  const ra = v.radioAlt / FT;
  if (ra < 2500) {
    const c = ra < 100 ? UI.amber : UI.text;
    text(ctx, `RA ${Math.round(ra)}`, x + w / 2, y + h + 12, 12, c, 'center', 700);
  }
}

function vsi(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const fpm = d.view.vy / FPM;
  const cy = y + h / 2;
  const half = h / 2 - 6;
  const pos = (f: number) => cy - Math.sign(f) * Math.sqrt(Math.min(Math.abs(f), 2000) / 2000) * half;
  roundRect(ctx, x, y, w, h, 8, 'rgba(255,255,255,0.03)', UI.line);
  ctx.strokeStyle = UI.dim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const f of [-2000, -1000, -500, 0, 500, 1000, 2000]) {
    ctx.moveTo(x + 2, pos(f));
    ctx.lineTo(x + (f === 0 ? 14 : 8), pos(f));
  }
  ctx.stroke();
  text(ctx, '1', x + 16, pos(1000), 9, UI.dim);
  text(ctx, '1', x + 16, pos(-1000), 9, UI.dim);
  const danger = d.view.radioAlt < 300 && fpm < -1000;
  const color = danger ? UI.red : fpm < -700 && d.view.radioAlt < 60 ? UI.amber : UI.green;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + w - 2, cy);
  ctx.lineTo(x + 4, pos(fpm));
  ctx.stroke();
  const shown = Math.round(fpm / 10) * 10;
  text(ctx, `${shown > 0 ? '+' : ''}${shown}`, x + w / 2, y - 9, 11, color, 'center', 700);
  text(ctx, 'V/S FPM', x + w / 2, y + h + 12, 9, UI.dim, 'center', 700, UI.sans);
}

// ---- Engine, flaps, gear ----------------------------------------------------

function systems(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const v = d.view;
  roundRect(ctx, x, y, w, h, 8, 'rgba(255,255,255,0.03)', UI.line);

  // N1 gauges, one per engine.
  const r = 19;
  const a0 = Math.PI * 0.8;
  const a1 = Math.PI * 2.2;
  const angleOf = (n: number) => a0 + (a1 - a0) * clamp(n, 0, 1.05) / 1.05;
  const gy = y + 48;
  label(ctx, 'N1 %', x + 34, y + 9);
  v.engines.forEach((e, i) => {
    const gx = x + 26 + i * 44;
    const color = e.fire !== null || e.mode === 'off' ? UI.red : e.mode === 'running' ? UI.green : UI.amber;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.arc(gx, gy, r, a0, a1);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(gx, gy, r, a0, angleOf(e.n));
    ctx.stroke();
    if (e.mode === 'running') {
      const cmdA = angleOf(leverTargetN(v.throttle, v.reverse));
      ctx.strokeStyle = UI.cyan;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(cmdA) * (r - 5), gy + Math.sin(cmdA) * (r - 5));
      ctx.lineTo(gx + Math.cos(cmdA) * (r + 4), gy + Math.sin(cmdA) * (r + 4));
      ctx.stroke();
    }
    text(ctx, `${(e.n * 100).toFixed(0)}`, gx, gy, 13, UI.white, 'center', 700);
    text(ctx, `ENG ${i + 1}`, gx, gy + 24, 9, UI.dim, 'center', 700, UI.sans);
    const state = e.fire !== null ? 'FIRE' : e.mode === 'running' ? 'RUN' : e.mode === 'starting' ? 'START' : 'OFF';
    text(ctx, state, gx, y + h - 34, 11, color, 'center', 700);
  });
  const gx = x + 48;
  // Green once the blades are fully in reverse pitch, amber while they move.
  const revColor = v.reverser > 0.98 ? UI.green : v.reverser > 0.02 ? UI.amber : UI.dim;
  if (v.reverser > 0.02) {
    text(ctx, `REV ${Math.abs(d.thrustFrac * 100).toFixed(0)}%`, gx, y + h - 17, 10, revColor, 'center', 700);
  } else {
    text(ctx, `THR ${(d.thrustFrac * 100).toFixed(0)}%`, gx, y + h - 17, 10, UI.dim, 'center', 700);
  }

  // Throttle lever: forward range above the idle gate, reverse range below it.
  const lx = x + 110;
  const ly0 = y + 18;
  const lh = h - 46;
  const fwdH = Math.round(lh * 0.74);
  const idleY = ly0 + fwdH;
  label(ctx, 'THR', lx - 9, y + 9);
  roundRect(ctx, lx - 3, ly0, 6, fwdH, 3, 'rgba(255,255,255,0.12)');
  roundRect(ctx, lx - 3, idleY + 4, 6, lh - fwdH - 4, 3, 'rgba(255,194,61,0.18)');
  ctx.strokeStyle = UI.dim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(lx - 8, idleY + 2);
  ctx.lineTo(lx + 8, idleY + 2);
  ctx.stroke();
  const handleY = v.reverse > 0 ? idleY + 2 + v.reverse * (lh - fwdH - 2) : idleY - v.throttle * fwdH;
  roundRect(ctx, lx - 12, handleY - 5, 24, 10, 3, v.reverse > 0 ? UI.amber : UI.cyan);
  text(ctx, 'MAX', lx + 16, ly0 + 2, 8, UI.dim);
  text(ctx, 'IDLE', lx + 16, idleY, 8, UI.dim);
  text(ctx, 'REV', lx + 16, ly0 + lh - 2, 8, revColor);

  // Flaps.
  const fx = x + 168;
  label(ctx, 'FLAPS', fx - 4, y + 9);
  const stages = physicsConfig.aero.flaps;
  const fTop = y + 26;
  const fH = h - 64;
  roundRect(ctx, fx + 22, fTop, 5, fH, 2, 'rgba(255,255,255,0.12)');
  stages.forEach((st, i) => {
    const yy = fTop + (i / (stages.length - 1)) * fH;
    const sel = i === v.flapsSelect;
    text(ctx, st.label, fx + 8, yy, 13, sel ? UI.cyan : UI.dim, 'center', 700);
  });
  const fy = fTop + (v.flapsPos / (stages.length - 1)) * fH;
  roundRect(ctx, fx + 16, fy - 3, 17, 6, 2, Math.abs(v.flapsPos - v.flapsSelect) > 0.01 ? UI.amber : UI.green);
  const vfe = stages[v.flapsStuck ? Math.ceil(v.flapsPos) : v.flapsSelect].maxSpeedKt;
  if (vfe < 900) text(ctx, `VFE ${vfe}`, fx - 4, y + h - 17, 9, UI.dim, 'left', 700);

  // Gear.
  const gx2 = x + 232;
  label(ctx, 'GEAR', gx2 - 2, y + 9);
  const gearState = v.gearPos >= 0.999 ? 'down' : v.gearPos <= 0.001 ? 'up' : 'transit';
  const lampFill = gearState === 'down' ? 'rgba(89,242,139,0.2)' : gearState === 'transit' ? 'rgba(255,77,90,0.25)' : 'rgba(255,255,255,0.04)';
  const lampStroke = gearState === 'down' ? UI.green : gearState === 'transit' ? UI.red : UI.line;
  const lampText = gearState === 'down' ? 'DN' : gearState === 'transit' ? '▲▼' : 'UP';
  const boxes: [number, number][] = [
    [gx2 + 14, y + 24],
    [gx2, y + 56],
    [gx2 + 28, y + 56],
  ];
  for (const [bx, by] of boxes) {
    roundRect(ctx, bx, by, 26, 24, 4, lampFill, lampStroke);
    text(ctx, lampText, bx + 13, by + 12.5, 10, gearState === 'up' ? UI.dim : lampStroke, 'center', 700);
  }
  text(ctx, v.gearDown ? 'LEVER DN' : 'LEVER UP', gx2 + 27, y + 96, 9, UI.dim, 'center', 700);

  // Status lights.
  const chips: [string, boolean, string][] = [
    ['BRK', v.brakes > 0.05, UI.amber],
    ['SPLR', v.spoilers > 0.5, UI.green],
  ];
  let cx = gx2 - 6;
  const cyy = y + h - 26;
  for (const [t, on, c] of chips) {
    const wChip = t.length * 6.4 + 10;
    if (cx + wChip > x + w - 4) break;
    roundRect(ctx, cx, cyy, wChip, 18, 4, on ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.02)', on ? c : UI.line);
    text(ctx, t, cx + wChip / 2, cyy + 9.5, 9, on ? c : UI.dim, 'center', 700);
    cx += wChip + 4;
  }

  // Dedicated pitch-trim column.
  const tx = x + 318;
  label(ctx, 'TRIM', tx - 4, y + 9);
  const tTop = y + 26;
  const tH = h - 64;
  const tMid = tTop + tH / 2;
  roundRect(ctx, tx + 8, tTop, 5, tH, 2, 'rgba(255,255,255,0.12)');
  ctx.strokeStyle = UI.dim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx + 3, tMid);
  ctx.lineTo(tx + 18, tMid);
  ctx.stroke();
  const trimNorm = clamp(d.trim / physicsConfig.pitch.trimLimit, -1, 1);
  const ty = tMid - trimNorm * (tH / 2);
  roundRect(ctx, tx + 2, ty - 3, 17, 6, 2, UI.cyan);
  text(ctx, `${d.trim >= 0 ? '+' : ''}${d.trim.toFixed(2)}`, tx + 10, y + h - 17, 9, UI.dim, 'center', 700);
}

// ---- Vertical situation display ---------------------------------------------

function vsdDisplay(ctx: Ctx, d: HudData, x: number, y: number, w: number, h: number): void {
  const v = d.view;
  const dest = d.vsd.destination;
  roundRect(ctx, x, y, w, h, 8, 'rgba(255,255,255,0.03)', UI.line);
  label(ctx, 'VERTICAL PROFILE', x + 2, y - 9);

  const x0 = v.x - 1200;
  const x1 = Math.max(x0 + 5000, Math.min(x0 + 22000, dest.threshold + dest.length + 400));
  const top = Math.max(150, v.y * 1.6);
  const pad = 10;
  const px = (wx: number) => x + pad + ((wx - x0) / (x1 - x0)) * (w - pad * 2);
  const py = (wy: number) => y + h - 16 - (wy / top) * (h - 30);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Distance ticks every nautical mile from the threshold.
  ctx.strokeStyle = 'rgba(150,180,220,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = -12; k <= 12; k++) {
    const wx = dest.threshold - k * NM;
    if (wx < x0 || wx > x1) continue;
    ctx.moveTo(px(wx), y + 4);
    ctx.lineTo(px(wx), py(0));
    if (k > 0 && k % 2 === 0) text(ctx, `${k}`, px(wx), y + h - 6, 8, UI.dim, 'center');
  }
  ctx.stroke();

  // Ground and runways.
  ctx.fillStyle = 'rgba(138,90,43,0.35)';
  ctx.fillRect(x, py(0), w, h);
  for (const r of d.vsd.runways) {
    ctx.fillStyle = r.id === dest.id ? UI.white : UI.dim;
    ctx.fillRect(px(r.threshold), py(0) - 2, Math.max(2, px(r.threshold + r.length) - px(r.threshold)), 4);
  }

  // Glide slope from the aiming point.
  const tanG = Math.tan((d.vsd.glideDeg * Math.PI) / 180);
  ctx.strokeStyle = UI.magenta;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(px(d.vsd.aimX), py(0));
  const backX = Math.max(x0, d.vsd.aimX - top / tanG);
  ctx.lineTo(px(backX), py((d.vsd.aimX - backX) * tanG));
  ctx.stroke();
  ctx.setLineDash([]);

  // Best-landing ghost path.
  const ghost = d.vsd.ghost;
  if (ghost && ghost.runwayId === dest.id) {
    ctx.strokeStyle = 'rgba(127,232,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ghost.samples.forEach((s, i) => {
      const gx = px(s.x + dest.threshold);
      const gy = py(s.y);
      if (i === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    });
    ctx.stroke();
  }

  // Top-of-descent intercept marker when above the 3° path in cruise.
  const airborne = !v.legContact.some(Boolean);
  if (airborne && v.y > 60) {
    const todX = d.vsd.aimX - v.y / tanG;
    if (v.x < todX - 200 && todX <= x1) {
      const tx = px(todX);
      const ay0 = py(v.y);
      ctx.strokeStyle = 'rgba(94,225,255,0.35)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px(v.x), ay0);
      ctx.lineTo(tx, ay0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = UI.cyan;
      ctx.beginPath();
      ctx.moveTo(tx, ay0 - 4);
      ctx.lineTo(tx + 4, ay0);
      ctx.lineTo(tx, ay0 + 4);
      ctx.lineTo(tx - 4, ay0);
      ctx.closePath();
      ctx.fill();
      text(ctx, 'TOD', tx, ay0 - 9, 8, UI.cyan, 'center', 700);
    }
  }

  // 30-second trend from the current velocity.
  const ax = px(v.x);
  const ay = py(v.y);
  ctx.strokeStyle = UI.green;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(px(v.x + v.vx * 30), py(Math.max(0, v.y + v.vy * 30)));
  ctx.stroke();

  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(-v.pitch);
  ctx.fillStyle = UI.white;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-6, -5);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-6, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();

  text(ctx, `${Math.round(top / FT / 50) * 50} ft`, x + w - 6, y + 10, 9, UI.dim, 'right');
}

// ---- Top bar, warnings, callouts --------------------------------------------

function topBar(ctx: Ctx, d: HudData, W: number): void {
  const v = d.view;
  const dist = d.distToThreshold;
  let distText: string;
  let distColor: string | undefined;
  if (dist >= 0) {
    distText = `${(dist / NM).toFixed(1)} NM`;
  } else {
    const remM = d.runway.length + dist;
    const remFt = remM / FT;
    if (remM < 0) {
      distText = 'OVERRUN';
      distColor = UI.red;
    } else {
      distText = `${formatThousands(remFt)} FT REM`;
      distColor = remFt < 600 ? UI.red : remFt < 1500 ? UI.amber : undefined;
    }
  }
  const segments: { label: string; value: string; color?: string }[] = [
    { label: `${d.runway.code} RWY ${d.runway.designator}`, value: distText, color: distColor },
    {
      label: d.headwindKt === 0 ? 'WIND' : d.headwindKt > 0 ? 'HEADWIND' : 'TAILWIND',
      value: d.headwindKt === 0 ? 'CALM' : `${Math.abs(d.headwindKt)} KT`,
      color: d.headwindKt < 0 ? UI.amber : undefined,
    },
    { label: 'GROUND SPEED', value: `${Math.round(v.vx / KT)} KT` },
  ];
  if (d.gsDevDeg !== null) {
    segments.push({
      label: `${d.vsd.glideDeg}° TARGET V/S`,
      value: `${Math.round(glideRateFpm(v.vx) / 10) * 10} FPM`,
      color: UI.cyan,
    });
  } else {
    let phase = 'EN ROUTE';
    if (v.crashed) phase = 'STOP';
    else if (v.legContact.some(Boolean)) phase = dist < 0 ? 'ROLLOUT' : 'DEPARTURE';
    else if (dist < 300 && dist > -d.runway.length && v.vy < 0) {
      phase = v.radioAlt <= 50 * FT ? 'FLARE' : 'FINAL';
    }
    segments.push({ label: 'PHASE', value: phase, color: UI.cyan });
  }
  const segW = 130;
  const papiW = 150;
  const total = segments.length * segW + papiW;
  let x = W / 2 - total / 2;
  const y = 12;
  roundRect(ctx, x - 8, y, total + 16, 44, 10, UI.bg, UI.line);
  for (const s of segments) {
    ctx.fillStyle = UI.line;
    ctx.fillRect(x + segW - 4, y + 9, 1, 26);
    text(ctx, s.label, x + 8, y + 14, 10, UI.dim, 'left', 700, UI.sans);
    text(ctx, s.value, x + 8, y + 30, 14, s.color ?? UI.text, 'left', 700);
    x += segW;
  }
  text(ctx, 'PAPI', x + 8, y + 14, 9, UI.dim, 'left', 700, UI.sans);
  // Pilot's view: outer unit on the left, inner on the right.
  if (d.papi) {
    const units = [...d.papi].reverse();
    units.forEach((white, i) => {
      ctx.fillStyle = white ? '#ffffff' : '#ff3b3b';
      ctx.shadowColor = white ? 'rgba(255,255,255,0.8)' : 'rgba(255,59,59,0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x + 14 + i * 16, y + 30, 5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.shadowBlur = 0;
  } else {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.arc(x + 14 + i * 16, y + 30, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (d.gsDevDeg !== null) {
    const dev = d.gsDevDeg;
    const onPath = d.papi?.filter(Boolean).length === 2;
    const c = onPath ? UI.green : Math.abs(dev) < 0.8 ? UI.amber : UI.red;
    const path = onPath ? 'ON PATH' : `${dev >= 0 ? '▲' : '▼'}${Math.abs(dev).toFixed(1)}°`;
    text(ctx, path, x + 84, y + 30, 12, c, 'left', 700);
  }
  if (d.simRate > 1) {
    const bx = W / 2 + total / 2 + 18;
    roundRect(ctx, bx, y + 8, 44, 28, 7, 'rgba(255,194,61,0.16)', UI.amber);
    text(ctx, `${d.simRate}×`, bx + 22, y + 22.5, 13, UI.amber, 'center', 800);
  }
}

function warningsBanner(ctx: Ctx, d: HudData, W: number): void {
  if (!d.warnings.length) return;
  const flash = Math.floor(d.time * 3) % 2 === 0;
  const y = 66;
  ctx.font = font(13, 800);
  const widths = d.warnings.map((w) => ctx.measureText(w.text).width + 26);
  const total = widths.reduce((a, b) => a + b, 0) + (d.warnings.length - 1) * 8;
  let x = W / 2 - total / 2;
  d.warnings.forEach((w, i) => {
    const c = w.level === 'red' ? UI.red : UI.amber;
    const on = w.level === 'amber' || flash;
    roundRect(ctx, x, y, widths[i], 26, 6, on ? (w.level === 'red' ? 'rgba(255,77,90,0.9)' : 'rgba(255,194,61,0.9)') : UI.bg, c);
    text(ctx, w.text, x + widths[i] / 2, y + 13.5, 13, on ? '#14080a' : c, 'center', 800);
    x += widths[i] + 8;
  });
}

function callout(ctx: Ctx, d: HudData, W: number, viewH: number): void {
  const c = d.callout;
  if (!c || c.age > 1.6) return;
  const alpha = clamp(1.6 - c.age, 0, 1);
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(3,8,15,0.9)';
  ctx.shadowBlur = 6;
  text(ctx, c.text, W / 2, viewH * 0.3, 34, UI.white, 'center', 800);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

/** Glass-cockpit HUD: instrument panel along the bottom, approach info along the top. */
export function drawHud(ctx: Ctx, d: HudData, W: number, H: number, scale: number): void {
  ctx.save();
  ctx.scale(scale, scale);
  const w = W / scale;
  const h = H / scale;
  const panelH = UI.panelHeight;
  const py = h - panelH;

  const grad = ctx.createLinearGradient(0, py - 16, 0, h);
  grad.addColorStop(0, 'rgba(7,12,22,0)');
  grad.addColorStop(0.077, '#253749');
  grad.addColorStop(0.09, '#101e2c');
  grad.addColorStop(1, '#060c15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, py - 16, w, panelH + 16);

  const iy = py + 22;
  const ih = panelH - 48;
  speedTape(ctx, d, 18, iy, 84, ih);
  attitude(ctx, d, 118, iy, 176, ih);
  altitudeTape(ctx, d, 310, iy, 86, ih);
  vsi(ctx, d, 404, iy, 40, ih);
  systems(ctx, d, 462, iy, 368, ih);
  const vsdX = 846;
  if (w - vsdX - 18 > 160) vsdDisplay(ctx, d, vsdX, iy, w - vsdX - 18, ih);

  topBar(ctx, d, w);
  warningsBanner(ctx, d, w);
  callout(ctx, d, w, py);
  ctx.restore();
}

export function hudScale(W: number): number {
  return clamp(W / 1360, 0.62, 1.25);
}
