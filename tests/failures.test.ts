import { describe, expect, it } from 'vitest';
import { destinationRunway, gameConfig } from '../src/config/gameConfig';
import { physicsConfig } from '../src/config/physicsConfig';
import { DEG, KT } from '../src/core/math';
import { activeWarnings } from '../src/game/callouts';
import { stepAircraft, type PilotCommands } from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import { gearJams } from '../src/sim/failures';
import { createTrimmedAircraft } from '../src/sim/trim';
import { viewFromState } from '../src/sim/view';

const dt = 1 / physicsConfig.sim.hz;
const gear = physicsConfig.gear;

function jammedAircraft() {
  const x = destinationRunway().threshold + gameConfig.world.aimingPointM - 8000;
  const y = 8000 * Math.tan(3 * DEG);
  const s = createTrimmedAircraft({ x, y, airspeed: 145 * KT, gamma: -3 * DEG, flapStage: 1, gearDown: false });
  s.gearJammed = true;
  const pilot = new Autopilot(destinationRunway());
  const fly = (seconds: number, override: Partial<PilotCommands> = {}) => {
    for (let i = 0; i < seconds / dt && !s.crashed; i++) {
      stepAircraft(s, { ...pilot.update(s, dt), gearAlternate: false, ...override }, null, dt, []);
    }
  };
  const warned = () => activeWarnings(viewFromState(s)).some((w) => w.text === 'GEAR JAMMED');
  return { s, fly, warned };
}

describe('gear jam', () => {
  it('is repeatable for a seed and follows the failure rate', () => {
    const seeds = Array.from({ length: 2000 }, (_, i) => i * 7919);
    const jams = seeds.filter((seed) => gearJams(seed, 0.3));
    expect(seeds.filter((seed) => gearJams(seed, 0.3))).toEqual(jams);
    expect(jams.length / seeds.length).toBeGreaterThan(0.25);
    expect(jams.length / seeds.length).toBeLessThan(0.35);
    expect(seeds.some((seed) => gearJams(seed, 0))).toBe(false);
    expect(seeds.every((seed) => gearJams(seed, 1))).toBe(true);
  });

  it('warns only once the lever is down, and the gear stays up', () => {
    const { s, fly, warned } = jammedAircraft();
    fly(1, { gearDown: false });
    expect(warned()).toBe(false);
    fly(gear.extendTime * 2, { gearDown: true });
    expect(s.gearPos).toBe(0);
    expect(warned()).toBe(true);
  });

  it('ignores alternate extension while the lever is up', () => {
    const { s, fly } = jammedAircraft();
    fly(1, { gearDown: false, gearAlternate: true });
    expect(s.gearAlternate).toBe(false);
  });

  it('extends slowly by gravity and cannot be retracted afterwards', () => {
    const { s, fly, warned } = jammedAircraft();
    fly(dt, { gearDown: true, gearAlternate: true });
    expect(warned()).toBe(false);
    fly(gear.extendTime * 2, { gearDown: true });
    expect(s.gearPos).toBeGreaterThan(0.3);
    expect(s.gearPos).toBeLessThan(0.7);
    fly(gear.alternateExtendTime, { gearDown: false });
    expect(s.gearPos).toBe(1);
  });

  it('retracts normally before it jams', () => {
    const { s, fly } = jammedAircraft();
    s.gearDown = true;
    s.gearPos = 1;
    fly(gear.retractTime + 1, { gearDown: false });
    expect(s.gearPos).toBe(0);
  });

  it('ends in a gear-up landing if ignored, a normal one if handled', () => {
    const ignored = jammedAircraft();
    ignored.fly(200);
    expect(ignored.s.crashed).toBe('GEAR-UP LANDING');

    const handled = jammedAircraft();
    handled.fly(10, { gearDown: true });
    handled.fly(dt, { gearDown: true, gearAlternate: true });
    handled.fly(200);
    expect(handled.s.crashed).toBeNull();
    expect(handled.s.legs[0].contact).toBe(true);
  });
});
