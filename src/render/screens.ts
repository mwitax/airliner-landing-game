import { gameConfig } from '../config/gameConfig';
import type { Checklist } from '../game/checklist';
import type { LandingResult } from '../game/grading';
import { UI } from './hud';

type Ctx = CanvasRenderingContext2D;

const GRADE_COLOR: Record<string, string> = {
  BUTTER: '#ffd65a',
  FIRM: UI.green,
  HARD: UI.amber,
  FAIL: UI.red,
};

function text(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 600, family = UI.sans): void {
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

function panel(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 30;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 16);
  ctx.fillStyle = 'rgba(8,13,24,0.9)';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = UI.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 16);
  ctx.stroke();
}

function keyCap(ctx: Ctx, key: string, x: number, y: number): number {
  ctx.font = `700 11px ${UI.mono}`;
  const w = Math.max(22, ctx.measureText(key).width + 12);
  ctx.beginPath();
  ctx.roundRect(x, y - 10, w, 20, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.stroke();
  text(ctx, key, x + w / 2, y + 0.5, 11, UI.text, 'center', 700, UI.mono);
  return w;
}

export const CONTROL_LIST: [string, string][] = [
  ['← → / A D', 'Nose up / down (hold Shift for fine control)'],
  ['↑ ↓ / W S', 'Throttle up / down · X idle'],
  ['↓ / S', 'Reverse: at idle on the ground, press again'],
  ['F / Shift+F', 'Flaps down / up a stage'],
  ['G', 'Landing gear'],
  ['E', 'Alternate gear extension (gear lever down)'],
  ['Space / B', 'Wheel brakes'],
  ['I / Shift+I', 'Engine start / shutdown'],
  ['R', 'Secure a failed engine and fire its extinguisher'],
  ['H', 'Best-landing ghost on/off'],
  ['T', 'Cruise speed 1× / 2× / 4×'],
  ['+ / - / 0', 'Zoom / reset zoom (or mouse wheel)'],
  ['Esc / P', 'Pause · Backspace restart'],
  ['M', 'Mute'],
];

function controlsTable(ctx: Ctx, x: number, y: number, rowH = 26): void {
  CONTROL_LIST.forEach(([keys, what], i) => {
    const yy = y + i * rowH;
    let kx = x;
    for (const k of keys.split(' / ')) kx += keyCap(ctx, k, kx, yy) + 6;
    text(ctx, what, x + 150, yy, 13, UI.dim, 'left', 500);
  });
}

export type MenuChoice = 'approach' | 'flight';
export type MenuAction = MenuChoice | 'start' | 'light' | 'wind' | 'failures' | 'help' | 'mute';
export interface MenuState {
  selected: MenuChoice;
  best: { score: number; grade: string } | null;
  light: string;
  wind: string;
  failures: string;
  muted: boolean;
}

const orange = '#ffae52';
const ink = '#0c192a';

function menuLayout(W: number, H: number) {
  const portrait = W < H * 0.95;
  const scale = Math.min(portrait ? W / 470 : W / 1120, H / (portrait ? 810 : 610), 1.35);
  const x = portrait ? (W - 408 * scale) / 2 : W * 0.066;
  const y = portrait ? H - 548 * scale : H * 0.46 - 248 * scale;
  const footer = (H - y) / scale - 48;
  const buttons: { id: MenuAction; x: number; y: number; w: number; h: number }[] = [
    { id: 'approach', x: 0, y: 162, w: 408, h: 78 },
    { id: 'flight', x: 0, y: 250, w: 408, h: 78 },
    { id: 'light', x: 0, y: 346, w: 198, h: 48 },
    { id: 'wind', x: 210, y: 346, w: 198, h: 48 },
    { id: 'failures', x: 0, y: 404, w: 408, h: 48 },
    { id: 'start', x: 0, y: footer - 17, w: 139, h: 34 },
    { id: 'help', x: 158, y: footer - 17, w: 108, h: 34 },
    { id: 'mute', x: 286, y: footer - 17, w: 120, h: 34 },
  ];
  return { x, y, scale, buttons, portrait };
}

export function menuActionAt(W: number, H: number, px: number, py: number): MenuAction | null {
  const { x, y, scale, buttons } = menuLayout(W, H);
  const u = (px - x) / scale;
  const v = (py - y) / scale;
  return buttons.find(b => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h)?.id ?? null;
}

function conditionIcon(ctx: Ctx, x: number, y: number, icon: 'light' | 'wind' | 'failures'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.strokeStyle = orange;
  ctx.beginPath();
  if (icon === 'failures') {
    ctx.moveTo(0, -9);
    ctx.lineTo(10, 8);
    ctx.lineTo(-10, 8);
    ctx.closePath();
    ctx.moveTo(0, -3);
    ctx.lineTo(0, 2);
    ctx.moveTo(0, 5);
    ctx.lineTo(0, 5.1);
  } else if (icon === 'light') {
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.moveTo(8, 0);
      ctx.lineTo(10, 0);
    }
  } else {
    ctx.moveTo(-10, 0);
    ctx.lineTo(7, 0);
    ctx.arc(7, -3, 3, Math.PI / 2, -Math.PI, true);
    ctx.moveTo(-7, -5);
    ctx.lineTo(-1, -5);
    ctx.arc(-1, -7, 2, Math.PI / 2, -Math.PI, true);
    ctx.moveTo(-6, 5);
    ctx.lineTo(3, 5);
    ctx.arc(3, 7.5, 2.5, -Math.PI / 2, Math.PI);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawMenu(ctx: Ctx, W: number, H: number, s: MenuState): void {
  const { x, y, scale, buttons, portrait } = menuLayout(W, H);
  ctx.save();
  const shade = portrait ? ctx.createLinearGradient(0, H, 0, H * 0.23) : ctx.createLinearGradient(0, 0, W * 0.63, 0);
  shade.addColorStop(0, 'rgba(4,14,30,0.94)');
  shade.addColorStop(0.52, 'rgba(7,20,38,0.65)');
  shade.addColorStop(1, 'rgba(7,20,38,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);
  const fade = ctx.createLinearGradient(0, H, 0, H * 0.69);
  fade.addColorStop(0, 'rgba(5,14,29,0.85)');
  fade.addColorStop(1, 'rgba(5,14,29,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.save();
  ctx.transform(1, 0, -0.2, 1, 10, 0);
  ctx.letterSpacing = '-1px';
  text(ctx, gameConfig.title, 0, 49, 99, UI.white, 'left', 900);
  const end = ctx.measureText(gameConfig.title).width + 13;
  ctx.fillStyle = orange;
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = 1 - i * 0.28;
    ctx.fillRect(end + 17 * i, 7, 11, 72);
  }
  ctx.restore();
  ctx.letterSpacing = '3.5px';
  text(ctx, gameConfig.subtitle.toUpperCase(), 4, 116, 12, '#ffcc91', 'left', 750);
  ctx.letterSpacing = '0px';

  for (const b of buttons) {
    const cy = b.y + b.h / 2;
    if (b.id === 'start') {
      keyCap(ctx, 'ENTER', b.x, cy);
      text(ctx, 'Start flight', b.x + 62, cy, 13, UI.white);
      continue;
    }
    if (b.id === 'help' || b.id === 'mute') {
      const help = b.id === 'help';
      keyCap(ctx, help ? '/' : 'M', b.x, cy);
      text(ctx, help ? 'Controls' : s.muted ? 'Sound off' : 'Sound on', b.x + 31, cy, 13, UI.text);
      continue;
    }
    const selected = s.selected === b.id;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = selected ? orange : 'rgba(10,24,41,0.83)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffc88d' : 'rgba(213,231,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const fg = selected ? ink : UI.white;
    if (b.id === 'light' || b.id === 'wind' || b.id === 'failures') {
      conditionIcon(ctx, b.x + 24, cy, b.id);
      text(ctx, s[b.id], b.x + 46, cy, 14, fg);
      keyCap(ctx, { light: 'L', wind: 'V', failures: 'F' }[b.id], b.x + b.w - 36, cy);
    } else {
      const sc = gameConfig.scenarios[b.id];
      ctx.fillStyle = selected ? 'rgba(31,24,18,0.12)' : 'rgba(200,219,244,0.12)';
      ctx.beginPath();
      ctx.roundRect(19, cy - 15, 30, 30, 6);
      ctx.fill();
      text(ctx, b.id === 'approach' ? '1' : '2', 34, cy, 15, fg, 'center', 750, UI.mono);
      text(ctx, sc.label, 66, cy - 11, 21, fg, 'left', 750);
      text(ctx, sc.detail, 66, cy + 13, 13, selected ? '#3f3020' : '#c2d2e2', 'left', 500);
      ctx.beginPath();
      ctx.moveTo(376, cy - 6);
      ctx.lineTo(382, cy);
      ctx.lineTo(376, cy + 6);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  if (s.best) text(ctx, `BEST LANDING   ${s.best.score} / 100   ·   ${s.best.grade}`, 3, 480, 12, '#ffcc91', 'left', 700, UI.mono);
  ctx.restore();
}

export function drawHelp(ctx: Ctx, W: number, H: number): void {
  const w = 520;
  const h = CONTROL_LIST.length * 26 + 80;
  ctx.save();
  ctx.fillStyle = 'rgba(3,6,12,0.5)';
  ctx.fillRect(0, 0, W, H);
  const scale = Math.min(1, W / (w + 24), H / (h + 24));
  ctx.scale(scale, scale);
  const x = (W / scale - w) / 2;
  const y = (H / scale - h) / 2;
  panel(ctx, x, y, w, h);
  text(ctx, 'CONTROLS', x + 24, y + 28, 12, UI.cyan, 'left', 800);
  text(ctx, '/ to close', x + w - 24, y + 28, 11, UI.dim, 'right', 600);
  controlsTable(ctx, x + 24, y + 62);
  ctx.restore();
}

/** Electronic checklist, top left. Completed items turn green with a tick. */
export function drawChecklist(ctx: Ctx, scale: number, c: Checklist): void {
  const complete = c.items.every((i) => i.done);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(18, 70);
  panel(ctx, 0, 0, 270, 44 + c.items.length * 24);
  text(ctx, c.title, 16, 21, 13, complete ? UI.green : UI.amber, 'left', 800);
  if (complete) text(ctx, 'COMPLETE', 254, 21, 11, UI.green, 'right', 800);
  c.items.forEach((item, i) => {
    const y = 48 + i * 24;
    const color = item.done ? UI.green : UI.text;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(16, y - 7, 14, 14, 3);
    if (item.done) {
      ctx.moveTo(19, y);
      ctx.lineTo(22, y + 3.5);
      ctx.lineTo(27, y - 3.5);
    }
    ctx.stroke();
    text(ctx, item.text, 40, y, 12.5, color);
  });
  ctx.restore();
}

export type PauseAction = 'resume' | 'restart' | 'menu';

function pauseButtons(ctx: Ctx, W: number, H: number) {
  const w = 520;
  const h = CONTROL_LIST.length * 26 + 140;
  const x = W / 2 - w / 2;
  const y = Math.max(16, H / 2 - h / 2 - 40);
  const items: { id: PauseAction; key: string; label: string }[] = [
    { id: 'resume', key: 'Esc', label: 'Resume' },
    { id: 'restart', key: '⌫', label: 'Restart' },
    { id: 'menu', key: 'Q', label: 'Menu' },
  ];
  let bx = x + 24;
  const by = y + 66;
  const rects = items.map((it) => {
    ctx.font = `700 11px ${UI.mono}`;
    const kw = Math.max(22, ctx.measureText(it.key).width + 12);
    ctx.font = `600 13px ${UI.sans}`;
    const lw = ctx.measureText(it.label).width;
    const bw = kw + 8 + lw + 18;
    const rect = { ...it, x: bx, y: by - 14, w: bw, h: 28 };
    bx += bw + 10;
    return rect;
  });
  return { x, y, w, h, rects };
}

export function pauseActionAt(ctx: Ctx, W: number, H: number, px: number, py: number): PauseAction | null {
  for (const r of pauseButtons(ctx, W, H).rects) {
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r.id;
  }
  return null;
}

export function drawPause(ctx: Ctx, W: number, H: number): void {
  ctx.fillStyle = 'rgba(3,6,12,0.55)';
  ctx.fillRect(0, 0, W, H);
  const { x, y, w, h, rects } = pauseButtons(ctx, W, H);
  panel(ctx, x, y, w, h);
  text(ctx, 'PAUSED', x + 24, y + 32, 24, UI.white, 'left', 800);
  for (const r of rects) {
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = UI.line;
    ctx.stroke();
    const kw = keyCap(ctx, r.key, r.x + 8, r.y + 14);
    text(ctx, r.label, r.x + 8 + kw + 7, r.y + 14, 13, UI.text, 'left', 600);
  }
  controlsTable(ctx, x + 24, y + 106);
}

export type ResultsAction = 'again' | 'replay' | 'ghost' | 'menu';

function resultsButtons(ctx: Ctx, W: number, H: number, r: LandingResult, canReplay: boolean, ghostOn: boolean) {
  const w = 560;
  const h = 186 + r.rows.length * 34 + r.notes.length * 22;
  const x = W / 2 - w / 2;
  const y = Math.max(20, H / 2 - h / 2 - 40);
  const by = y + 120 + r.rows.length * 34 + 4 + r.notes.length * 22 + 16;
  const hints: { id: ResultsAction; key: string; label: string }[] = [{ id: 'again', key: 'Enter', label: 'Fly again' }];
  if (canReplay) hints.push({ id: 'replay', key: 'R', label: 'Replay' });
  hints.push({ id: 'ghost', key: 'H', label: ghostOn ? 'Ghost on' : 'Ghost off' }, { id: 'menu', key: 'Esc', label: 'Menu' });

  let kx = x + 28;
  const rects = hints.map((it) => {
    ctx.font = `700 11px ${UI.mono}`;
    const kw = Math.max(22, ctx.measureText(it.key).width + 12);
    ctx.font = `600 13px ${UI.sans}`;
    const lw = ctx.measureText(it.label).width;
    const bw = kw + 8 + lw + 16;
    const rect = { ...it, x: kx - 6, y: by - 14, w: bw, h: 28 };
    kx += kw + 8 + lw + 22;
    return rect;
  });
  return { x, y, w, h, by, rects };
}

export function resultsActionAt(
  ctx: Ctx,
  W: number,
  H: number,
  r: LandingResult,
  canReplay: boolean,
  ghostOn: boolean,
  px: number,
  py: number,
): ResultsAction | null {
  for (const b of resultsButtons(ctx, W, H, r, canReplay, ghostOn).rects) {
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return b.id;
  }
  return null;
}

export function drawResults(ctx: Ctx, W: number, H: number, r: LandingResult, newBest: boolean, canReplay: boolean, ghostOn: boolean): void {
  ctx.fillStyle = 'rgba(3,6,12,0.45)';
  ctx.fillRect(0, 0, W, H);
  const { x, y, w, h, rects } = resultsButtons(ctx, W, H, r, canReplay, ghostOn);
  panel(ctx, x, y, w, h);

  const color = GRADE_COLOR[r.grade];
  const titleSize = r.title.length > 12 ? 30 : 48;
  text(ctx, r.title, x + 28, y + 48, titleSize, color, 'left', 800);
  text(ctx, `${r.score}`, x + w - 28, y + 44, 44, UI.white, 'right', 800, UI.mono);
  text(ctx, '/ 100', x + w - 28, y + 74, 12, UI.dim, 'right', 700);
  if (newBest) text(ctx, 'NEW BEST', x + 30, y + 84, 12, '#ffd65a', 'left', 800);
  else if (r.destroyed) text(ctx, 'AIRCRAFT DESTROYED', x + 30, y + 84, 12, UI.red, 'left', 800);

  let yy = y + 120;
  for (const row of r.rows) {
    const dot = row.rating === 'good' ? UI.green : row.rating === 'ok' ? UI.amber : UI.red;
    ctx.fillStyle = row.max > 0 ? dot : UI.dim;
    ctx.beginPath();
    ctx.arc(x + 34, yy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, row.label, x + 50, yy, 14, UI.text, 'left', 600);
    text(ctx, row.value, x + w - 110, yy, 14, UI.white, 'right', 600, UI.mono);
    if (row.max > 0) text(ctx, `${Math.round(row.points)}/${row.max}`, x + w - 28, yy, 12, UI.dim, 'right', 600, UI.mono);
    yy += 34;
  }
  for (const n of r.notes) {
    text(ctx, n, x + 30, yy + 4, 12.5, UI.dim, 'left', 500);
    yy += 22;
  }
  for (const b of rects) {
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,180,220,0.18)';
    ctx.stroke();
    const kw = keyCap(ctx, b.key, b.x + 6, b.y + 14);
    text(ctx, b.label, b.x + 6 + kw + 8, b.y + 14, 13, UI.text, 'left', 600);
  }
}

export function drawTouchdownFlash(ctx: Ctx, W: number, viewH: number, flash: { grade: string; detail: string }, age: number): void {
  if (age > 3.2) return;
  const alpha = Math.min(1, (3.2 - age) / 0.6) * Math.min(1, age / 0.08);
  const key = flash.grade in GRADE_COLOR ? flash.grade : 'FAIL';
  ctx.globalAlpha = alpha;
  const scale = 1 + Math.max(0, 0.25 - age) * 1.2;
  ctx.shadowColor = 'rgba(4,9,20,0.85)';
  ctx.shadowBlur = 9;
  text(ctx, flash.grade, W / 2, viewH * 0.2, 54 * scale, GRADE_COLOR[key], 'center', 900);
  text(ctx, flash.detail, W / 2, viewH * 0.2 + 42, 16, UI.white, 'center', 700, UI.mono);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

function replayBarLayout(W: number, viewH: number) {
  const w = 460;
  const x = W / 2 - w / 2;
  const y = viewH - 96;
  return { w, x, y, barX: x + 18, barW: w - 36, barY: y + 40 };
}

/** Normalized [0, 1] seek target when clicking on the replay progress bar, else null. */
export function replayBarSeekAt(W: number, viewH: number, px: number, py: number): number | null {
  const b = replayBarLayout(W, viewH);
  if (px < b.barX - 4 || px > b.barX + b.barW + 4 || py < b.barY - 12 || py > b.barY + 14) return null;
  return Math.max(0, Math.min(1, (px - b.barX) / b.barW));
}

export function drawReplayBar(ctx: Ctx, W: number, viewH: number, info: { progress: number; speed: number; paused: boolean; camera: string; finished: boolean }): void {
  const { w, x, y, barX, barW, barY } = replayBarLayout(W, viewH);
  panel(ctx, x, y, w, 74);
  const blink = Math.floor(performance.now() / 500) % 2 === 0;
  ctx.fillStyle = blink ? UI.red : 'rgba(255,77,90,0.3)';
  ctx.beginPath();
  ctx.arc(x + 22, y + 22, 5, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, 'REPLAY', x + 34, y + 22, 13, UI.white, 'left', 800);
  const state = info.finished ? 'END' : info.paused ? 'PAUSED' : `${info.speed}×`;
  text(ctx, `${state} · CAM ${info.camera.toUpperCase()}`, x + w - 18, y + 22, 12, UI.cyan, 'right', 700, UI.mono);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(barX, barY, barW, 4);
  ctx.fillStyle = UI.cyan;
  ctx.fillRect(barX, barY, barW * info.progress, 4);
  text(ctx, 'Space pause · ← → speed · C camera · R restart · Esc back', x + w / 2, y + 60, 11, UI.dim, 'center', 600);
}

export function drawHint(ctx: Ctx, W: number, viewH: number, message: string, age: number): void {
  if (!message) return;
  ctx.save();
  const scale = Math.min(1, W / 640);
  ctx.translate(W / 2, viewH - 46);
  ctx.scale(scale, scale);
  const alpha = Math.min(1, age * 3);
  ctx.globalAlpha = alpha;
  ctx.font = `600 15px ${UI.sans}`;
  const w = ctx.measureText(message).width + 40;
  const x = -w / 2;
  const y = -18;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 36, 18);
  ctx.fillStyle = 'rgba(8,13,24,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(94,225,255,0.4)';
  ctx.stroke();
  text(ctx, message, 0, 0.5, 15, UI.text, 'center', 600);
  ctx.restore();
}

export function drawCornerHelp(ctx: Ctx, W: number): void {
  text(ctx, '/ controls', W - 16, 26, 12, 'rgba(255,255,255,0.55)', 'right', 600);
}
