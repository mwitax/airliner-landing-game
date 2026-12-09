import { physicsConfig } from '../config/physicsConfig';
import { clamp, expApproach } from '../core/math';
import { airDensity } from './aero';
import type { SimEvent } from './events';

const cfg = physicsConfig.engine;

export type EngineMode = 'off' | 'starting' | 'running';

export interface EngineState {
  mode: EngineMode;
  /** Gas generator speed, fraction of maximum (shown as RPM %). */
  n: number;
}

export function createEngine(running: boolean, throttle = 0): EngineState {
  return { mode: running ? 'running' : 'off', n: running ? targetN(throttle) : 0 };
}

/** Steady-state engine speed for a throttle lever position. */
export function targetN(throttle: number): number {
  return cfg.idleN + clamp(throttle, 0, 1) * (1 - cfg.idleN);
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
}

export function stepEngine(
  e: EngineState,
  throttle: number,
  airspeed: number,
  cmd: EngineCommands,
  dt: number,
  events: SimEvent[],
): void {
  if (cmd.cutoff && e.mode !== 'off') {
    e.mode = 'off';
    events.push({ type: 'engine', what: 'shutdown' });
  }
  if (cmd.ignition && e.mode === 'off') {
    e.mode = 'starting';
    events.push({ type: 'engine', what: 'starter' });
  }

  const windmill = Math.min(cfg.windmillMax, Math.max(0, airspeed) * cfg.windmillPerMs);

  switch (e.mode) {
    case 'off':
      e.n = expApproach(e.n, windmill, cfg.windmillTime, dt);
      break;
    case 'starting': {
      const target = Math.max(cfg.starterN, windmill);
      e.n = expApproach(e.n, target, cfg.starterTime, dt);
      if (e.n >= cfg.lightoffN) {
        e.mode = 'running';
        events.push({ type: 'engine', what: 'lightoff' });
      }
      break;
    }
    case 'running': {
      const target = targetN(throttle);
      e.n = expApproach(e.n, target, spoolTau(e.n, target > e.n), dt);
      break;
    }
  }
}

/** Fraction of maximum thrust the engine is producing (0..1), before airspeed lapse. */
export function thrustFraction(e: EngineState): number {
  if (e.mode !== 'running') return 0;
  if (e.n < cfg.idleN) return cfg.idleThrustFraction * clamp(e.n / cfg.idleN, 0, 1) ** 2;
  const k = clamp((e.n - cfg.idleN) / (1 - cfg.idleN), 0, 1);
  return cfg.idleThrustFraction + (1 - cfg.idleThrustFraction) * Math.pow(k, cfg.thrustExponent);
}

export function engineThrust(e: EngineState, airspeed: number, altitude: number): number {
  const lapse = Math.max(cfg.minLapseFactor, 1 - cfg.thrustLapsePerMs * Math.max(0, airspeed));
  const density = Math.pow(airDensity(altitude) / physicsConfig.environment.seaLevelDensity, cfg.densityExponent);
  return cfg.maxStaticThrust * thrustFraction(e) * lapse * density;
}

/** Thrust a lever position settles at, for trimming. */
export function steadyThrust(throttle: number, airspeed: number, altitude: number): number {
  return engineThrust({ mode: 'running', n: targetN(throttle) }, airspeed, altitude);
}
