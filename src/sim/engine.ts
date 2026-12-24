import { physicsConfig } from '../config/physicsConfig';
import { clamp, expApproach } from '../core/math';
import { airDensity } from './aero';
import type { SimEvent } from './events';

const cfg = physicsConfig.engine;
const rev = cfg.reverse;

export type EngineMode = 'off' | 'starting' | 'running';

export type EngineFault = 'flameout' | 'damaged' | 'fire';

/** One of the two engines. */
export interface EngineState {
  mode: EngineMode;
  /** Gas generator speed, fraction of maximum (shown as RPM %). */
  n: number;
  /** A damaged engine turns but never lights; a burnt one cannot be started at all. */
  condition: 'ok' | 'damaged' | 'burnt';
  /** Seconds it has been on fire, or null. */
  fire: number | null;
  /** Propeller blades edge-on to the airflow, so a stopped engine adds no drag. */
  feathered: boolean;
  /** A start has been attempted since it last failed. */
  relightTried: boolean;
}

export function createEngine(running: boolean, throttle = 0): EngineState {
  return { mode: running ? 'running' : 'off', n: running ? targetN(throttle) : 0, condition: 'ok', fire: null, feathered: !running, relightTried: false };
}

/** On fire, or dead with its propeller still dragging. */
export function needsSecuring(e: EngineState): boolean {
  return e.fire !== null || (e.mode === 'off' && !e.feathered);
}

/** A propeller being turned by the airflow instead of by its engine. */
export function isWindmilling(e: EngineState): boolean {
  return e.mode !== 'running' && !e.feathered;
}

/** Fail a running engine. A burning engine keeps its power until it is secured. */
export function failEngine(e: EngineState, fault: EngineFault, events: SimEvent[]): void {
  if (e.mode !== 'running') return;
  e.relightTried = false;
  if (fault === 'fire') {
    e.fire = 0;
    e.condition = 'burnt';
  } else {
    e.mode = 'off';
    if (fault === 'damaged') e.condition = 'damaged';
  }
  events.push({ type: 'engine', what: 'failed' });
}

/** Steady-state engine speed for a throttle lever position. */
export function targetN(throttle: number): number {
  return cfg.idleN + clamp(throttle, 0, 1) * (1 - cfg.idleN);
}

/** Steady-state engine speed for the lever, which is either forward of idle or in reverse. */
export function leverTargetN(throttle: number, reverse: number): number {
  if (reverse > 0) return cfg.idleN + clamp(reverse, 0, 1) * (rev.maxN - cfg.idleN);
  return targetN(throttle);
}

/** Spool time constant: turbines accelerate sluggishly at low RPM. */
function spoolTau(n: number, up: boolean): number {
  const base = up ? cfg.spoolUpTime : cfg.spoolDownTime;
  const low = clamp((cfg.idleN - n) / cfg.idleN, 0, 1);
  return base * (1 + (cfg.lowRpmSpoolFactor - 1) * low);
}

export interface EngineCommands {
  ignition: boolean;
  cutoff: boolean;
  /** Shut down and feather any engine that needs it, and put out its fire. */
  engineSecure: boolean;
}

export function stepEngine(
  e: EngineState,
  throttle: number,
  reverse: number,
  airspeed: number,
  cmd: EngineCommands,
  dt: number,
  events: SimEvent[],
): void {
  if (cmd.cutoff && e.mode !== 'off') {
    e.mode = 'off';
    e.feathered = true;
    events.push({ type: 'engine', what: 'shutdown' });
  }
  if (cmd.engineSecure && needsSecuring(e)) {
    e.mode = 'off';
    e.feathered = true;
    e.fire = null;
    events.push({ type: 'engine', what: 'shutdown' });
  }
  if (e.fire !== null) e.fire += dt;
  if (cmd.ignition && e.mode === 'off' && e.condition !== 'burnt') {
    e.mode = 'starting';
    e.feathered = false;
    e.relightTried = true;
    events.push({ type: 'engine', what: 'starter' });
  }

  const windmill = e.feathered ? 0 : Math.min(cfg.windmillMax, Math.max(0, airspeed) * cfg.windmillPerMs);

  switch (e.mode) {
    case 'off':
      e.n = expApproach(e.n, windmill, cfg.windmillTime, dt);
      break;
    case 'starting': {
      const target = Math.max(cfg.starterN, windmill);
      e.n = expApproach(e.n, target, cfg.starterTime, dt);
      // Fuel lights in a band around starter speed, so an engine still running down has to slow first.
      if (e.n >= cfg.lightoffN && e.n <= target * 1.1) {
        const lit = e.condition === 'ok';
        e.mode = lit ? 'running' : 'off';
        events.push({ type: 'engine', what: lit ? 'lightoff' : 'failed' });
      }
      break;
    }
    case 'running': {
      const target = leverTargetN(throttle, reverse);
      e.n = expApproach(e.n, target, spoolTau(e.n, target > e.n), dt);
      break;
    }
  }
}

/** Fraction of maximum thrust the engine is producing (0..1), before airspeed lapse. */
export function thrustFraction(e: Pick<EngineState, 'mode' | 'n'>, onGround = false): number {
  if (e.mode !== 'running') return 0;
  const idleFrac = onGround ? cfg.groundIdleThrustFraction : cfg.idleThrustFraction;
  if (e.n < cfg.idleN) return idleFrac * clamp(e.n / cfg.idleN, 0, 1) ** 2;
  const k = clamp((e.n - cfg.idleN) / (1 - cfg.idleN), 0, 1);
  return idleFrac + (1 - idleFrac) * Math.pow(k, cfg.thrustExponent);
}

/**
 * Net propeller thrust with both engines in this state, N. `reverser` is the blade position, 0 in forward pitch
 * and 1 in full reverse pitch; the thrust is negative once reverse wins.
 */
export function engineThrust(
  e: Pick<EngineState, 'mode' | 'n'>,
  airspeed: number,
  altitude: number,
  reverser = 0,
  onGround = false,
): number {
  const lapse = Math.max(cfg.minLapseFactor, 1 - cfg.thrustLapsePerMs * Math.max(0, airspeed));
  const density = Math.pow(airDensity(altitude) / physicsConfig.environment.seaLevelDensity, cfg.densityExponent);
  const forwardPower = thrustFraction(e, onGround);
  const backwardPower = thrustFraction(e, false);
  const forward = forwardPower * lapse;
  // Scaled so full reverse power gives maxThrustFraction. A reversed propeller
  // does not lose thrust with speed the way a forward one does.
  const backward = (backwardPower * rev.maxThrustFraction) / thrustFraction({ mode: 'running', n: rev.maxN });
  const r = clamp(reverser, 0, 1);
  return cfg.maxStaticThrust * density * (forward * (1 - r) - backward * r);
}

/** Thrust a lever position settles at, for trimming. */
export function steadyThrust(throttle: number, airspeed: number, altitude: number): number {
  return engineThrust({ mode: 'running', n: targetN(throttle) }, airspeed, altitude);
}
