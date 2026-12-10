import { describe, expect, it } from 'vitest';
import { gameConfig } from '../src/config/gameConfig';
import { physicsConfig } from '../src/config/physicsConfig';
import { FlightRecorder, ReplayPlayer } from '../src/game/replay';
import { createAircraft } from '../src/sim/aircraft';
import { viewFromState } from '../src/sim/view';

const dt = 1 / physicsConfig.sim.hz;
const base = viewFromState(createAircraft({ x: 0, y: 100 }));

/** Feed the recorder one frame per physics step over [from, to). */
function record(r: FlightRecorder, from: number, to: number, onStep?: (t: number) => void) {
  for (let t = from; t < to; t += dt) {
    r.push({ ...base, t }, []);
    onStep?.(t);
  }
}

describe('flight recorder', () => {
  it('keeps a long rollout until the landing is over', () => {
    const r = new FlightRecorder();
    record(r, 0, 20);
    r.markTouchdown(20);
    // Slow stop: the landing only finishes 43 s after touchdown.
    record(r, 20, 70, (t) => {
      if (Math.abs(t - 63) < dt / 2) r.stopAfter(2, t);
    });
    const last = r.frames[r.frames.length - 1].view.t;
    expect(last).toBeGreaterThan(64.9);
    expect(last).toBeLessThan(65.1);
    expect(r.frames[0].view.t).toBeLessThan(20 - 14.9);
  });

  it('drops a touch-and-go and keeps the landing that follows', () => {
    const r = new FlightRecorder();
    record(r, 0, 20);
    r.markTouchdown(20);
    record(r, 20, 25);
    r.clearTouchdown();
    // Go around for 150 s, longer than the post-touchdown cap, then land and stop.
    record(r, 25, 175);
    r.markTouchdown(175);
    record(r, 175, 200, (t) => {
      if (Math.abs(t - 195) < dt / 2) r.stopAfter(2, t);
    });
    const ts = r.frames.map((f) => f.view.t);
    expect(Math.min(...ts)).toBeLessThan(175 - 14.9);
    expect(Math.min(...ts)).toBeGreaterThan(175 - 16.1);
    expect(Math.max(...ts)).toBeGreaterThan(196.9);
  });

  it('keeps a creeping 7-minute rollout to the end, thinned after 30 s', () => {
    const r = new FlightRecorder();
    record(r, 0, 20);
    r.markTouchdown(20);
    record(r, 20, 460, (t) => {
      if (Math.abs(t - 451) < dt / 2) r.stopAfter(2, t);
    });
    const ts = r.frames.map((f) => f.view.t);
    expect(Math.max(...ts)).toBeGreaterThan(452.9);
    // At full rate this would be over 50,000 frames.
    expect(r.frames.length).toBeLessThan(11000);
    const gaps = ts.slice(1).map((t, i) => t - ts[i]);
    expect(Math.max(...gaps)).toBeLessThan(0.11);
  });

  it('keeps the stop of a 610-second rollout', () => {
    const r = new FlightRecorder();
    record(r, 0, 20);
    r.markTouchdown(20);
    record(r, 20, 640, (t) => {
      if (Math.abs(t - 630) < dt / 2) r.stopAfter(2, t);
    });
    const last = r.frames[r.frames.length - 1].view.t;
    expect(last).toBeGreaterThan(631.9);
    expect(last).toBeLessThan(632.2);
    expect(r.frames[0].view.t).toBeLessThan(20 - 14.9);
  });

  it('stays within its memory budget over an hour of rolling and still records the stop', () => {
    const r = new FlightRecorder();
    r.markTouchdown(0);
    let sent = 0;
    let i = 0;
    for (let t = 0; t < 3600; t += dt, i++) {
      const ev = i % 1000 === 0 ? ['click'] : [];
      sent += ev.length;
      r.push({ ...base, t }, ev);
    }
    r.stopAfter(0, 3600);
    r.push({ ...base, t: 3600 }, []);
    const { fullRateSeconds, maxThinnedFrames } = gameConfig.replay;
    expect(r.frames.length).toBeLessThanOrEqual(fullRateSeconds * 120 + 1 + maxThinnedFrames + 1);
    expect(r.frames[r.frames.length - 1].view.t).toBe(3600);
    expect(r.frames.reduce((n, f) => n + f.events.length, 0)).toBe(sent);
    const ts = r.frames.map((f) => f.view.t);
    expect(ts.every((t, k) => k === 0 || t > ts[k - 1])).toBe(true);
  });

  it('carries sound events from thinned steps onto the next kept frame', () => {
    const r = new FlightRecorder();
    r.markTouchdown(0);
    let sent = 0;
    let i = 0;
    for (let t = 0; t < 40; t += dt, i++) {
      const ev = i % 7 === 0 ? ['click'] : [];
      sent += ev.length;
      r.push({ ...base, t }, ev);
    }
    r.stopAfter(0, 40);
    r.push({ ...base, t: 40 }, []);
    expect(r.frames.reduce((n, f) => n + f.events.length, 0)).toBe(sent);
    expect(r.frames.length).toBeLessThan(30 * 120 + 10 * 10 + 5);
  });

  it('keeps a crash that happened without a wheel touchdown', () => {
    const r = new FlightRecorder();
    record(r, 0, 30);
    // Gear-up landing: no wheel ever touches, the airframe hits at t = 30.
    r.stopAfter(4, 30);
    record(r, 30, 52);
    const ts = r.frames.map((f) => f.view.t);
    expect(Math.min(...ts)).toBeLessThan(30 - 14.9);
    expect(Math.max(...ts)).toBeLessThan(34.1);
  });

  it('seeks to an arbitrary replay progress position', () => {
    const r = new FlightRecorder();
    record(r, 0, 10);
    const p = new ReplayPlayer(r.frames);
    p.seek(0.5);
    expect(p.progress).toBeCloseTo(0.5, 2);
    expect(p.view().t).toBeCloseTo(5, 1);
    p.seek(1);
    expect(p.finished).toBe(true);
    p.seek(0);
    expect(p.view().t).toBeCloseTo(0, 1);
  });
});
