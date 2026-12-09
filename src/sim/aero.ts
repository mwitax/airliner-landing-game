import { physicsConfig, type FlapStage } from '../config/physicsConfig';
import { clamp, lerp, smoothstep } from '../core/math';

const { aero, airframe, pitch, environment } = physicsConfig;

const inducedK = 1 / (Math.PI * airframe.oswald * (airframe.wingSpan ** 2 / airframe.wingArea));

/** Air density at a height above sea level (ISA troposphere). */
export function airDensity(altitude: number): number {
  const h = clamp(altitude, -500, 11000);
  return environment.seaLevelDensity * Math.pow(1 - 2.2558e-5 * h, 4.2559);
}

/** Flap coefficients for a continuous flap position (0 .. stages-1). */
export function flapParams(flapPos: number): FlapStage {
  const stages = aero.flaps;
  const p = clamp(flapPos, 0, stages.length - 1);
  const i = Math.min(Math.floor(p), stages.length - 2);
  const t = p - i;
  const a = stages[i];
  const b = stages[i + 1];
  return {
    label: t < 0.5 ? a.label : b.label,
    deflectionDeg: lerp(a.deflectionDeg, b.deflectionDeg, t),
    cl0: lerp(a.cl0, b.cl0, t),
    stallAlpha: lerp(a.stallAlpha, b.stallAlpha, t),
    cd0: lerp(a.cd0, b.cd0, t),
    cm0: lerp(a.cm0, b.cm0, t),
    maxSpeedKt: lerp(a.maxSpeedKt, b.maxSpeedKt, t),
  };
}

export interface LiftResult {
  cl: number;
  /** 0 before the stall, 1 once the flow has fully separated. */
  stall: number;
  /** 0..1 buffet intensity, starting just before the stall. */
  buffet: number;
}

/** Lift coefficient with a smooth stall break and flat-plate behaviour beyond it. */
export function liftCoefficient(alpha: number, flapPos: number): LiftResult {
  const f = flapParams(flapPos);
  const a = aero.liftSlope;
  const linear = f.cl0 + a * alpha;
  const flatPlate = aero.flatPlateLift * Math.sin(2 * alpha);

  if (alpha >= 0) {
    const peak = f.cl0 + a * f.stallAlpha;
    const breakBlend = smoothstep(f.stallAlpha - 1.0 * (Math.PI / 180), f.stallAlpha + 1.5 * (Math.PI / 180), alpha);
    const decay = 1 - aero.stallLiftLoss * smoothstep(f.stallAlpha, f.stallAlpha + aero.stallBreakWidth, alpha);
    const fade = 1 - smoothstep(f.stallAlpha + aero.stallBreakWidth, Math.PI / 4, alpha);
    const post = Math.max(peak * decay * fade, flatPlate);
    const cl = lerp(linear, post, breakBlend);
    const stall = smoothstep(f.stallAlpha - 0.5 * (Math.PI / 180), f.stallAlpha + 3 * (Math.PI / 180), alpha);
    const buffet = smoothstep(f.stallAlpha - aero.buffetOnset, f.stallAlpha + 1 * (Math.PI / 180), alpha);
    return { cl, stall, buffet };
  }

  const neg = aero.negativeStallAlpha;
  const blend = smoothstep(neg, neg - 4 * (Math.PI / 180), alpha);
  const stall = smoothstep(neg, neg - 3 * (Math.PI / 180), alpha);
  return { cl: lerp(linear, Math.min(flatPlate, f.cl0 + a * neg), blend), stall, buffet: stall };
}

export interface AeroInput {
  alpha: number;
  flapPos: number;
  gearPos: number;
  spoilers: number;
  /** Height of the wing above the ground, metres. */
  wingHeight: number;
  /** Elevator, -1..1, positive is nose up. */
  elevator: number;
  pitchRate: number;
  airspeed: number;
}

export interface AeroResult {
  cl: number;
  cd: number;
  cm: number;
  stall: number;
  buffet: number;
  /** 0..1 strength of ground effect. */
  groundEffect: number;
}

export function aeroCoefficients(input: AeroInput): AeroResult {
  const { alpha, flapPos, gearPos, spoilers, wingHeight, elevator, pitchRate } = input;
  const f = flapParams(flapPos);
  const lift = liftCoefficient(alpha, flapPos);

  // Ground effect: more lift and much less induced drag within about one span of the ground.
  const span = airframe.wingSpan;
  const h = Math.max(wingHeight, 0.1);
  const ge = Math.pow(1 - clamp(h / (span * aero.groundEffect.maxHeightSpans), 0, 1), 2);
  const r = (16 * h) / span;
  const inducedFactor = (r * r) / (1 + r * r);

  const cl = lift.cl * (1 + aero.groundEffect.liftGain * ge) - aero.spoilerLiftDump * spoilers;

  const cd =
    aero.cd0 +
    f.cd0 +
    aero.gearCd * gearPos +
    aero.spoilerCd * spoilers +
    inducedK * cl * cl * inducedFactor +
    lift.stall * aero.flatPlateDrag * Math.sin(alpha) ** 2;

  const v = Math.max(input.airspeed, 10);
  const cm =
    pitch.cm0 +
    f.cm0 +
    pitch.cmAlpha * Math.sin(alpha) +
    pitch.cmElevator * elevator +
    pitch.cmq * ((pitchRate * airframe.meanChord) / (2 * v)) +
    pitch.stallBreakCm * lift.stall -
    aero.groundEffect.noseDownCm * ge;

  return { cl, cd, cm, stall: lift.stall, buffet: lift.buffet, groundEffect: ge };
}

/** Highest lift coefficient the wing reaches at this flap setting (free air). */
export function maxLiftCoefficient(flapPos: number): number {
  let best = 0;
  for (let a = 0; a < 0.5; a += 0.002) best = Math.max(best, liftCoefficient(a, flapPos).cl);
  return best;
}

/** 1 g stall speed, m/s, at sea level for a flap position. */
export function stallSpeed(flapPos: number, mass = airframe.mass): number {
  const clMax = maxLiftCoefficient(flapPos);
  return Math.sqrt((2 * mass * environment.gravity) / (environment.seaLevelDensity * airframe.wingArea * clMax));
}

/** Reference landing speed: 1.23 × the 1 g stall speed. */
export function vref(flapPos: number, mass = airframe.mass): number {
  return 1.23 * stallSpeed(flapPos, mass);
}
