import { gameConfig } from '../config/gameConfig';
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
  ['Space / B', 'Wheel brakes'],
  ['I / Shift+I', 'Engine start / shutdown'],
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

export interface MenuState {
  selected: MenuChoice;
  best: { score: number; grade: string } | null;
  audioReady: boolean;
  time: number;
}

export type MenuChoice = 'approach' | 'flight';

interface MenuCard {
  id: MenuChoice;
  key: string;
  title: string;
  detail: string;
  /** Card rectangle; `cy` is its vertical centre line. */
  x: number;
  cy: number;
  w: number;
  h: number;
}

function menuLayout(W: number, H: number) {
  const x = Math.max(40, W * 0.06);
  const titleY = H * 0.17;
  const subtitleY = titleY + Math.min(60, W * 0.05);
  const firstCardY = subtitleY + 56;
  const options: Pick<MenuCard, 'id' | 'key' | 'title' | 'detail'>[] = [
    { id: 'approach', key: '1', title: gameConfig.scenarios.approach.label, detail: gameConfig.scenarios.approach.detail },
    { id: 'flight', key: '2', title: gameConfig.scenarios.flight.label, detail: gameConfig.scenarios.flight.detail },
  ];
  const cards: MenuCard[] = options.map((o, i) => ({ ...o, x, cy: firstCardY + i * 80, w: 440, h: 64 }));
  return { x, titleY, subtitleY, cards, promptY: firstCardY + cards.length * 80 };
}

/** The menu card under a point in canvas CSS pixels, if any. */
export function menuCardAt(W: number, H: number, px: number, py: number): MenuChoice | null {
  for (const c of menuLayout(W, H).cards) {
    if (px >= c.x && px <= c.x + c.w && py >= c.cy - 30 && py <= c.cy - 30 + c.h) return c.id;
  }
  return null;
}

export function drawMenu(ctx: Ctx, W: number, H: number, s: MenuState): void {
  const grad = ctx.createLinearGradient(0, 0, W * 0.7, 0);
  grad.addColorStop(0, 'rgba(5,9,18,0.88)');
  grad.addColorStop(0.6, 'rgba(5,9,18,0.55)');
  grad.addColorStop(1, 'rgba(5,9,18,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const layout = menuLayout(W, H);
  const x = layout.x;
  text(ctx, gameConfig.title, x, layout.titleY, Math.min(96, W * 0.08), UI.white, 'left', 800);
  text(ctx, gameConfig.subtitle.toUpperCase(), x + 4, layout.subtitleY, 14, UI.cyan, 'left', 700);

  for (const o of layout.cards) {
    const sel = s.selected === o.id;
    const y = o.cy;
    ctx.beginPath();
    ctx.roundRect(o.x, y - 30, o.w, o.h, 12);
    ctx.fillStyle = sel ? 'rgba(94,225,255,0.14)' : 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.strokeStyle = sel ? UI.cyan : UI.line;
    ctx.stroke();
    keyCap(ctx, o.key, x + 16, y);
    text(ctx, o.title, x + 54, y - 9, 20, sel ? UI.white : UI.text, 'left', 700);
    text(ctx, o.detail, x + 54, y + 14, 13, UI.dim, 'left', 500);
  }
  const y = layout.promptY;
  const pulse = 0.6 + 0.4 * Math.sin(s.time * 3);
  ctx.globalAlpha = pulse;
  text(ctx, s.audioReady ? 'Press Enter to fly' : 'Press Enter or click to fly (turns on sound)', x, y + 4, 16, UI.white, 'left', 700);
  ctx.globalAlpha = 1;
  if (s.best) text(ctx, `Best landing: ${s.best.score} · ${s.best.grade}`, x, y + 36, 13, '#ffd65a', 'left', 700);

  if (W > 1100) {
    const cx = W - 520;
    const cy = H * 0.2;
    panel(ctx, cx - 24, cy - 40, 500, CONTROL_LIST.length * 26 + 70);
    text(ctx, 'CONTROLS', cx, cy - 14, 12, UI.cyan, 'left', 800);
    controlsTable(ctx, cx, cy + 16);
  }
  text(ctx, 'Original prototype · procedural audio · no assets', x, H - 28, 11, 'rgba(255,255,255,0.35)', 'left', 500);
}

export function drawHelp(ctx: Ctx, W: number, H: number): void {
  const w = 520;
  const h = CONTROL_LIST.length * 26 + 80;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2 - 60;
  panel(ctx, x, y, w, h);
  text(ctx, 'CONTROLS', x + 24, y + 28, 12, UI.cyan, 'left', 800);
  text(ctx, '/ to close', x + w - 24, y + 28, 11, UI.dim, 'right', 600);
  controlsTable(ctx, x + 24, y + 62);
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
  text(ctx, flash.grade, W / 2, viewH * 0.2, 54 * scale, GRADE_COLOR[key], 'center', 900);
  text(ctx, flash.detail, W / 2, viewH * 0.2 + 42, 16, UI.white, 'center', 700, UI.mono);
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
  const alpha = Math.min(1, age * 3);
  ctx.globalAlpha = alpha;
  ctx.font = `600 15px ${UI.sans}`;
  const w = ctx.measureText(message).width + 40;
  const x = W / 2 - w / 2;
  const y = viewH - 64;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 36, 18);
  ctx.fillStyle = 'rgba(8,13,24,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(94,225,255,0.4)';
  ctx.stroke();
  text(ctx, message, W / 2, y + 18.5, 15, UI.text, 'center', 600);
  ctx.globalAlpha = 1;
}

export function drawCornerHelp(ctx: Ctx, W: number): void {
  text(ctx, '/ controls', W - 16, 26, 12, 'rgba(255,255,255,0.55)', 'right', 600);
}
