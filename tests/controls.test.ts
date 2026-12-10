import { describe, expect, it } from 'vitest';
import { physicsConfig } from '../src/config/physicsConfig';
import { Controls, type KeyState } from '../src/input/controls';

const dt = 1 / physicsConfig.sim.hz;

/** A keyboard whose held keys the test sets directly. */
function fakeKeys() {
  const held = new Set<string>();
  const kb: KeyState = { shift: false, isDown: (...codes: string[]) => codes.some((c) => held.has(c)) };
  return { kb, held };
}

function hold(c: Controls, kb: KeyState, seconds: number, onGround: boolean) {
  for (let i = 0; i < seconds / dt; i++) c.update(dt, kb, onGround);
}

describe('throttle lever', () => {
  it('stops at the idle gate and needs a fresh press for reverse', () => {
    const c = new Controls();
    const { kb, held } = fakeKeys();
    c.throttle = 0.3;

    held.add('ArrowDown');
    hold(c, kb, 2, true);
    expect(c.throttle).toBe(0);
    expect(c.reverse).toBe(0);

    held.delete('ArrowDown');
    hold(c, kb, 0.1, true);
    held.add('ArrowDown');
    hold(c, kb, 1, true);
    expect(c.reverse).toBe(1);
    expect(c.commands().reverse).toBe(1);

    held.delete('ArrowDown');
    held.add('ArrowUp');
    hold(c, kb, 1.2, true);
    expect(c.reverse).toBe(0);
    expect(c.throttle).toBeGreaterThan(0);
  });

  it('cannot reach reverse in the air, even if the key is held through touchdown', () => {
    const c = new Controls();
    const { kb, held } = fakeKeys();
    held.add('ArrowDown');
    hold(c, kb, 1, false);
    expect(c.reverse).toBe(0);
    hold(c, kb, 1, true);
    expect(c.reverse).toBe(0);
  });

  it('keeps the gate closed when X cuts to idle while the key is held', () => {
    const c = new Controls();
    const { kb, held } = fakeKeys();
    c.throttle = 0.5;
    held.add('ArrowDown');
    hold(c, kb, 0.2, true);
    expect(c.throttle).toBeGreaterThan(0);
    c.press('KeyX', false);
    hold(c, kb, 1, true);
    expect(c.reverse).toBe(0);

    held.delete('ArrowDown');
    hold(c, kb, 0.1, true);
    held.add('ArrowDown');
    hold(c, kb, 1, true);
    expect(c.reverse).toBe(1);
  });

  it('returns to idle from reverse with X or on lift-off', () => {
    const c = new Controls();
    const { kb, held } = fakeKeys();
    held.add('ArrowDown');
    hold(c, kb, 0.5, true);
    expect(c.reverse).toBeGreaterThan(0.4);
    c.press('KeyX', false);
    expect(c.reverse).toBe(0);

    held.clear();
    hold(c, kb, 0.1, true);
    held.add('ArrowDown');
    hold(c, kb, 0.5, true);
    expect(c.reverse).toBeGreaterThan(0.4);
    held.clear();
    hold(c, kb, dt, false);
    expect(c.reverse).toBe(0);
  });

  it('scales stick rise rate when Shift fine control is held', () => {
    const fast = new Controls();
    const fine = new Controls();
    const kFast = fakeKeys();
    const kFine = fakeKeys();
    kFast.held.add('ArrowLeft');
    kFine.held.add('ArrowLeft');
    kFine.kb.shift = true;
    hold(fast, kFast.kb, 0.15, false);
    hold(fine, kFine.kb, 0.15, false);
    expect(fine.stick).toBeGreaterThan(0);
    expect(fine.stick).toBeLessThan(fast.stick * 0.5);
  });
});
