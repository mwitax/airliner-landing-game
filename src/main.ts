import { gameConfig, type TimeOfDay } from './config/gameConfig';
import { physicsConfig } from './config/physicsConfig';
import { Game, type DevOptions, type Scenario } from './game/game';
import { Keyboard } from './input/keyboard';
import { hudScale, UI } from './render/hud';
import { Renderer } from './render/renderer';

document.title = gameConfig.title.charAt(0) + gameConfig.title.slice(1).toLowerCase();

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const keyboard = new Keyboard(window);

// Developer shortcuts, e.g. ?scenario=approach&autopilot=1&skip=90&tod=dusk
const params = new URLSearchParams(location.search);
const dev: DevOptions = {
  scenario: (params.get('scenario') as Scenario | null) ?? undefined,
  autopilot: params.get('autopilot') === '1',
  skipSeconds: Number(params.get('skip') ?? 0) || undefined,
  timeOfDay: (params.get('tod') as TimeOfDay | null) ?? undefined,
};

const resize = () => renderer.resize(UI.panelHeight * hudScale(window.innerWidth));
resize();
window.addEventListener('resize', resize);

const game = new Game(renderer, keyboard, dev);
if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  game.click(e.offsetX, e.offsetY);
});
canvas.addEventListener('pointermove', (e) => game.pointerMove(e.offsetX, e.offsetY));
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    game.zoom(Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false },
);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) game.autoPause();
});
canvas.focus();

const dt = 1 / physicsConfig.sim.hz;
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  const frameDt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  game.handleInput();
  const rate = game.simRate;
  acc += frameDt * rate;
  let steps = 0;
  const maxSteps = physicsConfig.sim.maxStepsPerFrame * rate;
  while (acc >= dt && steps < maxSteps) {
    game.fixedUpdate(dt);
    acc -= dt;
    steps++;
  }
  if (steps >= maxSteps) acc = 0;
  game.render(frameDt, acc / dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
