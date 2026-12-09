export interface KeyPress {
  code: string;
  shift: boolean;
}

/** Keys the browser should not act on while the game has focus. */
const CAPTURED = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
  'Backspace',
  'Slash',
  'F1',
  'Backquote',
]);

/** Tracks held keys and queues fresh presses (auto-repeat ignored). */
export class Keyboard {
  private readonly held = new Set<string>();
  private readonly presses: KeyPress[] = [];
  shift = false;

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (CAPTURED.has(e.code)) e.preventDefault();
      this.shift = e.shiftKey;
      if (e.repeat) return;
      this.held.add(e.code);
      this.presses.push({ code: e.code, shift: e.shiftKey });
    });
    target.addEventListener('keyup', (e) => {
      this.shift = e.shiftKey;
      this.held.delete(e.code);
    });
    target.addEventListener('blur', () => this.held.clear());
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  drainPresses(): KeyPress[] {
    return this.presses.splice(0, this.presses.length);
  }
}
