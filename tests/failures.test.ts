import { describe, expect, it } from 'vitest';
import { destinationRunway, gameConfig } from '../src/config/gameConfig';
import { physicsConfig } from '../src/config/physicsConfig';
import { DEG, FT, KT } from '../src/core/math';
import { activeWarnings, CalloutSystem } from '../src/game/callouts';
import { vref } from '../src/sim/aero';
import { stepAircraft, type PilotCommands } from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import { rollEngineFailure, rollFailure } from '../src/sim/failures';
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
    for (const f of ['gear', 'flaps', 'engine', 'fire']) expect(always.filter((x) => x === f).length / seeds.length).toBeGreaterThan(0.2);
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

describe('engine failure', () => {
  function withFailure(fault: 'flameout' | 'damaged' | 'fire', delay = 1) {
    const flight = jammedAircraft();
    flight.s.gearJammed = false;
    flight.s.engineFailure = { engine: 1, fault, delay };
    return flight;
  }
  const manual = { engineSecure: false };
  const warnings = (s: ReturnType<typeof withFailure>['s']) => activeWarnings(viewFromState(s)).map((w) => w.text);

  it('is repeatable for a seed and only follows an engine roll', () => {
    expect(rollEngineFailure(7, 'gear')).toBeNull();
    expect(rollEngineFailure(7, 'fire')).toEqual(rollEngineFailure(7, 'fire'));
    const faults = new Set(Array.from({ length: 50 }, (_, i) => rollEngineFailure(i, 'engine')!.fault));
    expect(faults).toEqual(new Set(['flameout', 'damaged']));
  });

  it('halves the thrust, and drags until the engine is secured', () => {
    const { s, fly } = withFailure('damaged');
    fly(6, { ...manual, throttle: 1 });
    expect(s.engines.map((e) => e.mode)).toEqual(['running', 'off']);
    expect(warnings(s)).toContain('ENG 2 OUT');

    const secured = structuredClone(s);
    const step = (a: typeof s, engineSecure: boolean) => {
      const vx = a.vx;
      const cmd = { ...new Autopilot(destinationRunway()).update(a, dt), throttle: 1, engineSecure };
      stepAircraft(a, cmd, null, dt, []);
      return a.vx - vx;
    };
    expect(step(secured, true)).toBeGreaterThan(step(s, false));
    expect(secured.thrust).toBeCloseTo(s.thrust);
    expect(warnings(secured)).not.toContain('ENG 2 OUT');

    const healthy = jammedAircraft();
    healthy.fly(6, { throttle: 1 });
    expect(s.thrust / healthy.s.thrust).toBeGreaterThan(0.45);
    expect(s.thrust / healthy.s.thrust).toBeLessThan(0.55);
  });

  it('relights a flamed-out engine but not a damaged one', () => {
    for (const [fault, mode] of [['flameout', 'running'], ['damaged', 'off']] as const) {
      const { s, fly } = withFailure(fault);
      fly(3, manual);
      expect(s.engines[1].mode).toBe('off');
      fly(dt, { ...manual, ignition: true });
      expect(s.engines[1].mode).toBe('starting');
      fly(8, manual);
      expect(s.engines[1].mode).toBe(mode);
      expect(s.engines[0].mode).toBe('running');
    }
  });

  it('puts out a fire for good when secured, without touching the other engine', () => {
    const { s, fly } = withFailure('fire');
    fly(3, manual);
    expect(warnings(s)).toContain('ENG 2 FIRE');
    expect(s.engines[1].mode).toBe('running');
    fly(dt, { engineSecure: true });
    expect(s.engines[1]).toMatchObject({ mode: 'off', fire: null, feathered: true });
    fly(3, { ...manual, ignition: true });
    expect(s.engines.map((e) => e.mode)).toEqual(['running', 'off']);
  });

  it('destroys the aircraft if a fire is ignored, and the wreck falls to the ground', () => {
    const { s, fly } = withFailure('fire');
    fly(physicsConfig.engine.fireLimitSeconds - 1, manual);
    expect(s.crashed).toBeNull();
    fly(4, manual);
    expect(s.crashed).toBe('ENGINE FIRE');
    const height = s.y;
    expect(height).toBeGreaterThan(20);
    const idle = { ...new Autopilot(destinationRunway()).update(s, dt) };
    stepAircraft(s, idle, null, dt, []);
    expect(height - s.y).toBeLessThan(1);
    for (let i = 0; i < 20 / dt; i++) stepAircraft(s, idle, null, dt, []);
    expect(s.y).toBeCloseTo(1.5, 1);
  });

  it('waits until the aircraft is well clear of the ground', () => {
    const { s, fly } = withFailure('fire', 0);
    s.radioAlt = s.y = 40;
    fly(1);
    expect(s.engineFailure).not.toBeNull();
  });

  it('can still be landed on one engine', () => {
    const { s, fly } = withFailure('fire');
    fly(220);
    expect(s.crashed).toBeNull();
    expect(s.engines[1].mode).toBe('off');
    expect(s.legs[0].contact).toBe(true);
    expect(Math.abs(s.vx)).toBeLessThan(2);
  });
});
