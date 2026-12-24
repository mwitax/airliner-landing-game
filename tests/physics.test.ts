import { describe, expect, it } from 'vitest';
import { gameConfig, destinationRunway } from '../src/config/gameConfig';
import { physicsConfig } from '../src/config/physicsConfig';
import { DEG, FPM, KT, RAD } from '../src/core/math';
import { stallSpeed, vref } from '../src/sim/aero';
import {
  createAircraft,
  settleOnGround,
  stepAircraft,
  type AircraftState,
  type PilotCommands,
} from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import type { SimEvent } from '../src/sim/events';
import { createTrimmedAircraft } from '../src/sim/trim';
import { LandingMonitor } from '../src/game/landing';

const dt = 1 / physicsConfig.sim.hz;

function hold(s: AircraftState): PilotCommands {
  return {
    stick: 0,
    throttle: s.throttle,
    reverse: 0,
    brakes: 0,
    flapsSelect: s.flapsSelect,
    gearDown: s.gearDown,
    gearAlternate: false,
    ignition: false,
    cutoff: false,
    engineSecure: false,
  };
}

function run(s: AircraftState, seconds: number, cmd: (s: AircraftState) => PilotCommands, events: SimEvent[] = []) {
  for (let i = 0; i < seconds / dt; i++) {
    stepAircraft(s, cmd(s), null, dt, events);
    if (s.crashed) break;
  }
  return events;
}

describe('flight model', () => {
  it('has plausible stall and reference speeds', () => {
    const vs0 = stallSpeed(0) / KT;
    const vs2 = stallSpeed(2) / KT;
    expect(vs0).toBeGreaterThan(100);
    expect(vs0).toBeLessThan(125);
    expect(vs2).toBeGreaterThan(85);
    expect(vs2).toBeLessThan(100);
    expect(vref(2) / KT).toBeGreaterThan(105);
    expect(vref(2) / KT).toBeLessThan(125);
  });

  it('holds a trimmed 3° approach hands-off', () => {
    const v = vref(2) + 5 * KT;
    const s = createTrimmedAircraft({ x: 0, y: 400, airspeed: v, gamma: -3 * DEG, flapStage: 2, gearDown: true });
    run(s, 20, hold);
    expect(Math.abs(s.airspeed - v) / KT).toBeLessThan(4);
    expect(Math.abs(s.gamma * RAD + 3)).toBeLessThan(0.8);
    expect(s.crashed).toBeNull();
  });

  it('settles back after a pitch disturbance (positive stability)', () => {
    const s = createTrimmedAircraft({ x: 0, y: 600, airspeed: 140 * KT, gamma: 0, flapStage: 1, gearDown: false });
    const alpha0 = s.alpha;
    s.pitchRate = 4 * DEG;
    run(s, 8, hold);
    expect(Math.abs(s.alpha - alpha0) * RAD).toBeLessThan(1.0);
    expect(Math.abs(s.pitchRate) * RAD).toBeLessThan(1.0);
  });

  it('stalls with buffet and drops its nose when held nose-up at idle', () => {
    const s = createTrimmedAircraft({ x: 0, y: 1200, airspeed: 140 * KT, gamma: 0, flapStage: 0, gearDown: false });
    let maxStall = 0;
    let maxBuffet = 0;
    let sawNoseDrop = false;
    let maxPitch = -1;
    for (let i = 0; i < 30 / dt; i++) {
      stepAircraft(s, { ...hold(s), stick: 0.8, throttle: 0 }, null, dt, []);
      maxStall = Math.max(maxStall, s.stall);
      maxBuffet = Math.max(maxBuffet, s.buffet);
      maxPitch = Math.max(maxPitch, s.pitch);
      if (s.stall > 0.3 && s.pitchRate < -2 * DEG) sawNoseDrop = true;
    }
    expect(maxBuffet).toBeGreaterThan(0.5);
    expect(maxStall).toBeGreaterThan(0.3);
    expect(sawNoseDrop).toBe(true);
  });

  it('sits level on its gear when parked', () => {
    const s = createAircraft({ x: 500, y: 3.2, flapStage: 1, engineRunning: false });
    settleOnGround(s);
    expect(s.crashed).toBeNull();
    expect(s.legs[0].contact && s.legs[1].contact).toBe(true);
    expect(Math.abs(s.pitch * RAD)).toBeLessThan(1);
    expect(s.legs[0].compression).toBeGreaterThan(0.08);
    expect(s.legs[0].compression).toBeLessThan(physicsConfig.gear.legs[0].travel);
  });

  it('starts its engines, takes off and climbs within the runway', () => {
    const rwy = gameConfig.world.runways[0];
    const s = createAircraft({ x: rwy.threshold + 120, y: 3.2, flapStage: 1, engineRunning: false });
    settleOnGround(s);
    const events: SimEvent[] = [];
    let ignite = true;
    run(s, 12, (st) => {
      const c = { ...hold(st), ignition: ignite, brakes: 1 };
      ignite = false;
      return c;
    }, events);
    expect(s.engines.map((e) => e.mode)).toEqual(['running', 'running']);
    expect(events.some((e) => e.type === 'engine' && e.what === 'lightoff')).toBe(true);

    let liftoffX: number | null = null;
    run(s, 60, (st) => {
      const rotate = st.airspeed > 108 * KT;
      const pitchTarget = rotate ? 8 * DEG : 0;
      const stick = rotate ? Math.max(-1, Math.min(1, 2 * (pitchTarget - st.pitch) - 1.5 * st.pitchRate)) : 0;
      if (liftoffX === null && !st.legs[0].contact && st.y > 3) liftoffX = st.x;
      return { ...hold(st), throttle: 1, stick, gearDown: st.radioAlt < 15 };
    }, events);
    expect(s.crashed).toBeNull();
    expect(events.some((e) => e.type === 'tailstrike')).toBe(false);
    expect(liftoffX).not.toBeNull();
    expect(liftoffX! - rwy.threshold).toBeLessThan(rwy.length);
    expect(s.y).toBeGreaterThan(200);
  });

  it('collapses the main gear on a very hard touchdown', () => {
    const s = createAircraft({ x: 18400, y: 3.0, vx: 60, vy: -1000 * FPM, pitch: 3 * DEG, flapStage: 2, throttle: 0 });
    const events = run(s, 2, (st) => ({ ...hold(st), throttle: 0 }));
    expect(s.crashed).toBe('MAIN GEAR COLLAPSE');
    expect(events.some((e) => e.type === 'crash')).toBe(true);
  });

  it('reports a gear-up landing', () => {
    const s = createAircraft({ x: 18400, y: 2.0, vx: 60, vy: -0.5, pitch: 3 * DEG, flapStage: 2, gearDown: false });
    run(s, 4, (st) => ({ ...hold(st), throttle: 0 }));
    expect(s.crashed).toBe('GEAR-UP LANDING');
  });

  it('decelerates to a stop at idle on the runway without braking', () => {
    const rwy = destinationRunway();
    const s = createAircraft({ x: rwy.threshold + 200, y: 3.2, flapStage: 2, throttle: 0, engineRunning: true });
    settleOnGround(s);
    s.vx = 20 * KT;
    run(s, 100, (st) => ({ ...hold(st), throttle: 0, brakes: 0 }));
    expect(s.crashed).toBeNull();
    expect(Math.abs(s.vx)).toBeLessThan(1.5);
    expect(s.x).toBeLessThan(rwy.threshold + rwy.length);
  });
});

describe('reverse thrust', () => {
  /** Fly the autopilot down to main-gear touchdown on the destination runway. */
  function touchdown(): AircraftState {
    const rwy = destinationRunway();
    const dist = 1500;
    const s = createTrimmedAircraft({
      x: rwy.threshold + gameConfig.world.aimingPointM - dist,
      y: dist * Math.tan(3 * DEG),
      airspeed: vref(2) + 5 * KT,
      gamma: -3 * DEG,
      flapStage: 2,
      gearDown: true,
    });
    const ap = new Autopilot(rwy);
    for (let i = 0; i < 60 / dt && !s.legs[0].contact; i++) stepAircraft(s, ap.update(s, dt), null, dt, []);
    expect(s.legs[0].contact).toBe(true);
    return s;
  }

  /** Roll to a stop with full brakes, and optionally full reverse, from 2 s after touchdown. */
  function rollout(start: AircraftState, reverse: boolean) {
    const s = structuredClone(start);
    const t0 = s.t;
    let minThrust = 0;
    while (Math.abs(s.vx) > 1.5 && s.t - t0 < 90) {
      const on = s.t - t0 > 2;
      stepAircraft(s, { ...hold(s), throttle: 0, brakes: on ? 1 : 0, reverse: on && reverse ? 1 : 0 }, null, dt, []);
      minThrust = Math.min(minThrust, s.thrust);
    }
    return { distance: s.x - start.x, seconds: s.t - t0, minThrust, crashed: s.crashed };
  }

  it('is locked out in the air', () => {
    const s = createTrimmedAircraft({ x: 0, y: 300, airspeed: 130 * KT, gamma: -3 * DEG, flapStage: 2, gearDown: true });
    run(s, 5, (st) => ({ ...hold(st), throttle: 0, reverse: 1 }));
    expect(s.reverse).toBe(0);
    expect(s.reverser).toBe(0);
    expect(s.thrust).toBeGreaterThan(0);
  });

  it('pulls the aircraft up shorter than brakes alone', () => {
    const td = touchdown();
    const brakes = rollout(td, false);
    const both = rollout(td, true);
    console.log(
      `rollout: brakes ${brakes.seconds.toFixed(1)} s / ${brakes.distance.toFixed(0)} m, ` +
        `with reverse ${both.seconds.toFixed(1)} s / ${both.distance.toFixed(0)} m, peak reverse ${(-both.minThrust / 1000).toFixed(1)} kN`,
    );
    expect(brakes.crashed).toBeNull();
    expect(both.crashed).toBeNull();
    expect(brakes.minThrust).toBeGreaterThanOrEqual(0);
    expect(-both.minThrust).toBeGreaterThan(0.3 * physicsConfig.engine.maxStaticThrust);
    expect(-both.minThrust).toBeLessThan(0.45 * physicsConfig.engine.maxStaticThrust);
    expect(both.distance).toBeLessThan(0.9 * brakes.distance);
    expect(both.seconds).toBeLessThan(0.9 * brakes.seconds);
  });
});

describe('autoland', () => {
  it('flies the approach and lands softly in the touchdown zone', () => {
    const rwy = destinationRunway();
    const startDist = gameConfig.scenarios.approach.distanceM;
    const aim = rwy.threshold + gameConfig.world.aimingPointM;
    const s = createTrimmedAircraft({
      x: aim - startDist,
      y: startDist * Math.tan(3 * DEG),
      airspeed: 150 * KT,
      gamma: -3 * DEG,
      flapStage: 1,
      gearDown: false,
    });
    const ap = new Autopilot(rwy);
    const events: SimEvent[] = [];
    const monitor = new LandingMonitor(true);
    for (let i = 0; i < 240 / dt && monitor.phase !== 'done'; i++) {
      const stepEvents: SimEvent[] = [];
      stepAircraft(s, ap.update(s, dt), null, dt, stepEvents);
      for (const e of stepEvents) monitor.onEvent(e, s);
      monitor.update(s);
      events.push(...stepEvents);
    }
    const touch = events.find((e) => e.type === 'touch');
    expect(s.crashed).toBeNull();
    expect(touch).toBeDefined();
    if (touch?.type !== 'touch') return;
    expect(touch.leg).toBe('main');
    const sinkFpm = touch.sinkRate / FPM;
    const dist = touch.x - rwy.threshold;
    console.log(`autoland: ${sinkFpm.toFixed(0)} fpm at ${dist.toFixed(0)} m, stopped at ${(s.x - rwy.threshold).toFixed(0)} m`);
    expect(sinkFpm).toBeLessThan(gameConfig.grading.firmFpm);
    expect(dist).toBeGreaterThan(100);
    expect(dist).toBeLessThan(900);
    expect(Math.abs(s.vx)).toBeLessThan(2);
    expect(s.x).toBeLessThan(rwy.threshold + rwy.length);
    expect(monitor.result).not.toBeNull();
    expect(['BUTTER', 'FIRM']).toContain(monitor.result!.grade);
    expect(monitor.result!.score).toBeGreaterThan(75);
  });
});
