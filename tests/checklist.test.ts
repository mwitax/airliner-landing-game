import { describe, expect, it } from 'vitest';
import { DEG, KT } from '../src/core/math';
import { buildChecklist, checklistNeeded, landingFlaps, type ChecklistId } from '../src/game/checklist';
import { createEngine, failEngine } from '../src/sim/engine';
import { createTrimmedAircraft } from '../src/sim/trim';
import { viewFromState, type AircraftView } from '../src/sim/view';

const healthy = viewFromState(
  createTrimmedAircraft({ x: 0, y: 400, airspeed: 145 * KT, gamma: -3 * DEG, flapStage: 1, gearDown: false }),
);

function withFault(fault: 'flameout' | 'fire', extra: Partial<AircraftView> = {}): AircraftView {
  const bad = createEngine(true, 0.3);
  failEngine(bad, fault, []);
  return { ...healthy, engines: [createEngine(true, 0.3), bad], ...extra };
}
const ticks = (id: ChecklistId, v: AircraftView) => buildChecklist(id, v).items.map((i) => i.done);

describe('checklist', () => {
  it('opens only for a failure, including on a cold start', () => {
    expect(checklistNeeded(healthy)).toBeNull();
    expect(checklistNeeded({ ...healthy, engines: [createEngine(false), createEngine(false)] })).toBeNull();
    expect(checklistNeeded(withFault('fire'))).toBe('fire');
    expect(checklistNeeded(withFault('flameout'))).toBe('engine');
    expect(checklistNeeded({ ...healthy, gearStuck: true })).toBe('gear');
    expect(checklistNeeded({ ...healthy, flapsStuck: true })).toBe('flaps');
  });

  it('ticks the gear items off as the pilot works', () => {
    const v = { ...healthy, gearDown: true, gearStuck: true };
    expect(ticks('gear', v)).toEqual([true, false, false]);
    expect(ticks('gear', { ...v, gearAlternate: true, gearPos: 0.4 })).toEqual([true, true, false]);
    expect(ticks('gear', { ...v, gearAlternate: true, gearPos: 1 })).toEqual([true, true, true]);
  });

  it('drops the one-engine landing items after a relight', () => {
    const v = withFault('flameout');
    expect(ticks('engine', v)).toEqual([false, false, true, false]);
    v.engines[1].relightTried = true;
    expect(ticks('engine', v)).toEqual([true, false, true, false]);
    v.engines[1].mode = 'running';
    expect(ticks('engine', v)).toEqual([true, true]);
  });

  it('ticks the fire item only once the fire is out', () => {
    const v = withFault('fire');
    expect(ticks('fire', v)[0]).toBe(false);
    v.engines[1] = { ...v.engines[1], mode: 'off', fire: null, feathered: true };
    expect(ticks('fire', v)[0]).toBe(true);
  });

  it('ticks the jammed-flap speed only at REF or a little above', () => {
    const at = (kt: number) => ticks('flaps', { ...healthy, flapsStuck: true, flapsPos: 1, airspeed: kt * KT })[1];
    expect([120, 124, 130, 145].map(at)).toEqual([false, true, true, false]);
  });

  it('plans the landing speed for the flaps the failure leaves', () => {
    expect(landingFlaps(healthy)).toBe(2);
    expect(landingFlaps({ ...healthy, flapsStuck: true, flapsPos: 0 })).toBe(0);
    const oneEngine = withFault('flameout');
    expect(landingFlaps(oneEngine)).toBe(1);
    expect(landingFlaps({ ...oneEngine, flapsSelect: 2 })).toBe(2);
  });
});
