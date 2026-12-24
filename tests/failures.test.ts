import { describe, expect, it } from 'vitest';
import { destinationRunway, gameConfig } from '../src/config/gameConfig';
import { physicsConfig } from '../src/config/physicsConfig';
import { DEG, FT, KT } from '../src/core/math';
import { activeWarnings, CalloutSystem } from '../src/game/callouts';
import { vref } from '../src/sim/aero';
import { stepAircraft, type PilotCommands } from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import { rollFailure } from '../src/sim/failures';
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

describe('failure roll', () => {
  it('is repeatable for a seed, follows the rate and picks every failure', () => {
    const seeds = Array.from({ length: 2000 }, (_, i) => i * 7919);
    const roll = (rate: number) => seeds.map((seed) => rollFailure(seed, rate));
    const some = roll(0.3);
    expect(roll(0.3)).toEqual(some);
    const share = some.filter(Boolean).length / seeds.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.35);
    expect(roll(0).some(Boolean)).toBe(false);
    const always = roll(1);
    expect(always.every(Boolean)).toBe(true);
    for (const f of ['gear', 'flaps']) expect(always.filter((x) => x === f).length / seeds.length).toBeGreaterThan(0.45);
  });
});

describe('gear jam', () => {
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

describe('flap jam', () => {
  /** An approach with the flaps jammed at a stage, flown to a stop. */
  function landWithFlaps(stage: number) {
    const { s, fly } = jammedAircraft();
    s.gearJammed = false;
    s.flapsJammed = true;
    s.flapsSelect = s.flapsPos = stage;
    let touchdownSpeed = 0;
    for (let i = 0; i < 220 && !s.crashed; i++) {
      fly(1);
      if (!touchdownSpeed && s.legs[0].contact) touchdownSpeed = s.airspeed;
    }
    return { s, touchdownSpeed };
  }

  it('lets the flaps retract but not extend', () => {
    const { s, fly } = jammedAircraft();
    s.flapsJammed = true;
    fly(5, { flapsSelect: 2 });
    expect(s.flapsPos).toBe(1);
    expect(s.flapsStuck).toBe(true);
    fly(5, { flapsSelect: 0 });
    expect(s.flapsPos).toBe(0);
    expect(s.flapsStuck).toBe(false);
  });

  it('warns, but does not nag about low flaps the pilot cannot lower', () => {
    const { s, fly } = jammedAircraft();
    const low = () => new CalloutSystem().update({ ...viewFromState(s), radioAlt: 200 * FT, vy: -3, gearPos: 1 }).map((c) => c.text);
    s.flapsJammed = true;
    s.flapsSelect = s.flapsPos = 0;
    fly(dt, { flapsSelect: 0 });
    expect(low()).toContain('TOO LOW FLAPS');
    fly(dt, { flapsSelect: 2 });
    expect(low()).not.toContain('TOO LOW FLAPS');
    expect(activeWarnings(viewFromState(s)).map((w) => w.text)).toContain('FLAPS JAMMED');
  });

  it.each([0, 1])('can still be landed and stopped on the runway at flaps %i', (stage) => {
    const { s, touchdownSpeed } = landWithFlaps(stage);
    const rwy = destinationRunway();
    expect(s.crashed).toBeNull();
    expect(s.flapsPos).toBe(stage);
    expect(touchdownSpeed).toBeGreaterThan(vref(2));
    expect(Math.abs(s.vx)).toBeLessThan(2);
    expect(s.x).toBeGreaterThan(rwy.threshold);
    expect(s.x).toBeLessThan(rwy.threshold + rwy.length);
  });
});
