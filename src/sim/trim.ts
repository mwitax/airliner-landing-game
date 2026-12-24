import { physicsConfig } from '../config/physicsConfig';
import { aeroCoefficients, airDensity, flapParams } from './aero';
import { steadyThrust, targetN } from './engine';
import { createAircraft, type AircraftState } from './aircraft';
import type { WindSample } from './wind';

const P = physicsConfig;

export interface TrimResult {
  alpha: number;
  pitch: number;
  elevator: number;
  throttle: number;
  thrust: number;
  /** False when the requested condition needs more than full thrust. */
  ok: boolean;
}

function bisect(f: (x: number) => number, lo: number, hi: number, iterations = 60): number {
  let flo = f(lo);
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) {
      lo = mid;
      flo = fm;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Steady, unaccelerated flight at airspeed `v` (m/s) along flight path `gamma`
 * (rad, negative descending), out of ground effect.
 */
export function trimFor(v: number, gamma: number, flapPos: number, gearPos: number, altitude: number): TrimResult {
  const W = P.airframe.mass * P.environment.gravity;
  const q = 0.5 * airDensity(altitude) * v * v;
  const S = P.airframe.wingArea;
  const coeffs = (alpha: number, elevator = 0) =>
    aeroCoefficients({ alpha, flapPos, gearPos, spoilers: 0, wingHeight: 1000, elevator, pitchRate: 0, airspeed: v });

  const stallAlpha = flapParams(flapPos).stallAlpha;
  const alpha = bisect((a) => q * S * coeffs(a).cl - W * Math.cos(gamma), -0.15, stallAlpha);
  const aero = coeffs(alpha);
  const thrustNeeded = q * S * aero.cd + W * Math.sin(gamma);
  const elevator = -(aero.cm + (thrustNeeded * P.pitch.thrustArm) / (q * S * P.airframe.meanChord)) / P.pitch.cmElevator;

  let throttle = 0;
  let ok = true;
  if (thrustNeeded > steadyThrust(0, v, altitude)) {
    if (thrustNeeded > steadyThrust(1, v, altitude)) {
      throttle = 1;
      ok = false;
    } else {
      throttle = bisect((t) => steadyThrust(t, v, altitude) - thrustNeeded, 0, 1);
    }
  }
  return { alpha, pitch: alpha + gamma, elevator, throttle, thrust: thrustNeeded, ok };
}

/** An aircraft already flying steadily: used for the approach start and in tests. */
export function createTrimmedAircraft(opts: {
  x: number;
  y: number;
  airspeed: number;
  gamma: number;
  flapStage: number;
  gearDown: boolean;
  wind?: WindSample;
}): AircraftState {
  const gearPos = opts.gearDown ? 1 : 0;
  const trim = trimFor(opts.airspeed, opts.gamma, opts.flapStage, gearPos, opts.y);
  const wind = opts.wind ?? { wx: 0, wy: 0 };
  const s = createAircraft({
    x: opts.x,
    y: opts.y,
    vx: opts.airspeed * Math.cos(opts.gamma) + wind.wx,
    vy: opts.airspeed * Math.sin(opts.gamma) + wind.wy,
    pitch: trim.pitch,
    throttle: trim.throttle,
    trim: trim.elevator,
    flapStage: opts.flapStage,
    gearDown: opts.gearDown,
    engineRunning: true,
  });
  s.engine.n = targetN(trim.throttle);
  s.airspeed = opts.airspeed;
  s.alpha = trim.alpha;
  s.gamma = opts.gamma;
  s.wind = wind;
  return s;
}
