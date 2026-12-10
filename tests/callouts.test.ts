import { describe, expect, it } from 'vitest';
import { DEG, FT, KT } from '../src/core/math';
import { CalloutSystem } from '../src/game/callouts';
import { createTrimmedAircraft } from '../src/sim/trim';
import { viewFromState, type AircraftView } from '../src/sim/view';

const base = viewFromState(
  createTrimmedAircraft({ x: 0, y: 300, airspeed: 115 * KT, gamma: -3 * DEG, flapStage: 2, gearDown: true }),
);

/** Descend from one radio altitude to another at about 600 ft/min, returning every callout. */
function descend(c: CalloutSystem, fromFt: number, toFt: number): string[] {
  const out: string[] = [];
  const steps = 200;
  for (let i = 0; i <= steps; i++) {
    const ft = fromFt + ((toFt - fromFt) * i) / steps;
    const v: AircraftView = { ...base, t: i * 0.05, radioAlt: ft * FT, vy: -3, legContact: [false, false] };
    out.push(...c.update(v).map((x) => x.text));
  }
  return out;
}

describe('altitude callouts', () => {
  it('stays quiet on the first frame of a replay that starts below 500 ft', () => {
    const c = new CalloutSystem();
    expect(descend(c, 136, 90)).toEqual(['100']);
  });

  it('still calls 500 on an approach that starts above it', () => {
    const c = new CalloutSystem();
    expect(descend(c, 1400, 450)).toEqual(['500']);
  });

  it('calls 20, RETARD, and 10 without swallowing 20 when throttle is above idle', () => {
    const c = new CalloutSystem();
    const out: string[] = [];
    for (let i = 0; i <= 100; i++) {
      const ft = 30 - (25 * i) / 100;
      const v: AircraftView = {
        ...base,
        t: i * 0.05,
        radioAlt: ft * FT,
        vy: -2.5,
        throttle: 0.4,
        gearPos: 1,
        legContact: [false, false],
      };
      out.push(...c.update(v).map((x) => x.text));
    }
    expect(out).toContain('20');
    expect(out).toContain('RETARD');
    expect(out).toContain('10');
  });
});
