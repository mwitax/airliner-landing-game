import { isOnRunwaySurface } from '../config/gameConfig';
import { physicsConfig, type GearLegConfig } from '../config/physicsConfig';
import { approach, clamp, expApproach, FPM, KT, wrapAngle } from '../core/math';
import { aeroCoefficients, airDensity } from './aero';
import { createEngine, engineThrust, failEngine, isWindmilling, stepEngine, type EngineState } from './engine';
import type { SimEvent } from './events';
import type { EngineFailure } from './failures';
import type { WindField, WindSample } from './wind';

const P = physicsConfig;
const G = P.environment.gravity;
const MASS = P.airframe.mass;
const INERTIA = P.airframe.pitchInertia;

/** What the pilot is asking for this step. Selector positions are absolute; `ignition`, `cutoff` and `engineSecure` are one-shot. */
export interface PilotCommands {
  /** -1..1, positive pulls the nose up. */
  stick: number;
  /** Lever position 0 (idle) .. 1 (full). */
  throttle: number;
  /** Lever travel past idle into reverse, 0..1. Only works with the main wheels on the ground. */
  reverse: number;
  brakes: number;
  flapsSelect: number;
  gearDown: boolean;
  /** One-shot: release the gear to fall under gravity. Needs the lever down. */
  gearAlternate: boolean;
  ignition: boolean;
  cutoff: boolean;
  engineSecure: boolean;
}

export interface LegState {
  /** How far the strut is compressed, metres. */
  compression: number;
  compressionRate: number;
  contact: boolean;
  bottomed: boolean;
  /** Normal force on the leg, N. */
  load: number;
  wheelOmega: number;
  /** Accumulated wheel rotation for drawing, radians. */
  wheelAngle: number;
  /** Tyre slip speed against the runway, m/s (tyre smoke while the wheel spins up). */
  slip: number;
}

export interface AircraftState {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pitch: number;
  pitchRate: number;

  stick: number;
  trim: number;
  elevator: number;
  throttle: number;
  /** Reverse lever position in effect, 0..1. */
  reverse: number;
  /** Propeller blade position: 0 forward pitch .. 1 full reverse pitch. */
  reverser: number;
  brakes: number;
  flapsSelect: number;
  flapsPos: number;
  /** Failure: the flaps can retract but not extend. */
  flapsJammed: boolean;
  /** The flaps should be extending but the jam is holding them. */
  flapsStuck: boolean;
  gearDown: boolean;
  /** 0 retracted .. 1 down and locked. */
  gearPos: number;
  /** Failure: the hydraulics cannot extend the gear. */
  gearJammed: boolean;
  /** The gear has been released by alternate extension and cannot be retracted again. */
  gearAlternate: boolean;
  /** The gear should be extending but the jam is holding it. */
  gearStuck: boolean;
  spoilers: number;
  engines: EngineState[];
  /** An engine failure still to come. */
  engineFailure: EngineFailure | null;
  legs: LegState[];
  tailContact: boolean;
  crashed: string | null;

  // Derived each step, for the HUD, audio and grading.
  airspeed: number;
  alpha: number;
  gamma: number;
  cl: number;
  stall: number;
  buffet: number;
  thrust: number;
  gLoad: number;
  groundEffect: number;
  /** Height of the main wheels above the ground, metres. */
  radioAlt: number;
  wind: WindSample;
}

export interface AircraftInit {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  pitch?: number;
  throttle?: number;
  trim?: number;
  flapStage?: number;
  gearDown?: boolean;
  engineRunning?: boolean;
}

function newLeg(): LegState {
  return { compression: 0, compressionRate: 0, contact: false, bottomed: false, load: 0, wheelOmega: 0, wheelAngle: 0, slip: 0 };
}

export function createAircraft(init: AircraftInit): AircraftState {
  const throttle = init.throttle ?? 0;
  const flaps = init.flapStage ?? 0;
  const gearDown = init.gearDown ?? true;
  const running = init.engineRunning ?? true;
  const s: AircraftState = {
    t: 0,
    x: init.x,
    y: init.y,
    vx: init.vx ?? 0,
    vy: init.vy ?? 0,
    pitch: init.pitch ?? 0,
    pitchRate: 0,
    stick: 0,
    trim: init.trim ?? 0,
    elevator: init.trim ?? 0,
    throttle,
    reverse: 0,
    reverser: 0,
    brakes: 0,
    flapsSelect: flaps,
    flapsPos: flaps,
    flapsJammed: false,
    flapsStuck: false,
    gearDown,
    gearPos: gearDown ? 1 : 0,
    gearJammed: false,
    gearAlternate: false,
    gearStuck: false,
    spoilers: 0,
    engines: [createEngine(running, throttle), createEngine(running, throttle)],
    engineFailure: null,
    legs: P.gear.legs.map(newLeg),
    tailContact: false,
    crashed: null,
    airspeed: Math.hypot(init.vx ?? 0, init.vy ?? 0),
    alpha: 0,
    gamma: 0,
    cl: 0,
    stall: 0,
    buffet: 0,
    thrust: 0,
    gLoad: 1,
    groundEffect: 0,
    radioAlt: 0,
    wind: { wx: 0, wy: 0 },
  };
  s.radioAlt = mainWheelHeight(s);
  return s;
}

/** Let a parked aircraft settle onto its struts, then zero the clock. */
export function settleOnGround(s: AircraftState): void {
  const cmd: PilotCommands = {
    stick: 0,
    throttle: s.throttle,
    reverse: 0,
    brakes: 1,
    flapsSelect: s.flapsSelect,
    gearDown: true,
    gearAlternate: false,
    ignition: false,
    cutoff: false,
    engineSecure: false,
  };
  const dt = 1 / P.sim.hz;
  const sink: SimEvent[] = [];
  const x0 = s.x;
  // Start with the main wheels just touching so the struts take the weight gently.
  s.y = -P.gear.legs[0].y + 0.005;
  s.pitch = 0;
  s.vy = 0;
  for (let i = 0; i < 4 * P.sim.hz; i++) {
    stepAircraft(s, cmd, null, dt, sink);
    s.x = x0;
    s.vx = 0;
  }
  s.t = 0;
  s.vx = 0;
  s.vy = 0;
  s.pitchRate = 0;
  s.brakes = 0;
  for (const leg of s.legs) leg.wheelOmega = 0;
}

const rotX = (lx: number, ly: number, c: number, s: number) => lx * c - ly * s;
const rotY = (lx: number, ly: number, c: number, s: number) => lx * s + ly * c;

export function mainWheelHeight(s: AircraftState): number {
  const leg = P.gear.legs[0];
  return s.y + rotY(leg.x, leg.y, Math.cos(s.pitch), Math.sin(s.pitch));
}

/** Oleo gas spring force at a given stroke, stiffening into a hard stop past full travel. */
function oleoForce(lc: GearLegConfig, x: number): number {
  if (x <= 0) return 0;
  const stroke = Math.min(x, lc.travel);
  let f = lc.gasForce * (Math.pow(lc.gasLength / (lc.gasLength - stroke), lc.polytropic) - 1);
  if (x > lc.travel) f += lc.stiffness * P.gear.bottomStiffness * (x - lc.travel);
  return f;
}

/**
 * Tyre and oleo act in series: find the force at which tyre deflection plus
 * strut stroke add up to the wheel's penetration into the ground.
 */
function gearSpring(lc: GearLegConfig, pen: number): { force: number; strut: number } {
  let lo = 0;
  let hi = Math.min(lc.tyreStiffness * pen, oleoForce(lc, pen));
  for (let i = 0; i < 14; i++) {
    const f = (lo + hi) / 2;
    if (oleoForce(lc, pen - f / lc.tyreStiffness) > f) lo = f;
    else hi = f;
  }
  const force = (lo + hi) / 2;
  return { force, strut: Math.max(0, pen - force / lc.tyreStiffness) };
}

function crash(s: AircraftState, reason: string, events: SimEvent[]): void {
  if (s.crashed) return;
  s.crashed = reason;
  events.push({ type: 'crash', reason, x: s.x, speed: s.vx });
}

function bodyCrashReason(s: AircraftState, id: string): string {
  if (s.gearPos < 0.5) return 'GEAR-UP LANDING';
  if (id === 'nose' || id === 'prop' || id === 'bellyFwd') return 'NOSE-FIRST IMPACT';
  return 'FUSELAGE IMPACT';
}

/** After a crash the wreck falls if it was in the air, then slides to a stop on its belly. */
function stepWreck(s: AircraftState, dt: number): void {
  s.pitchRate = 0;
  if (s.y > 5) {
    s.vy -= G * dt;
    s.y += s.vy * dt;
  } else {
    s.vx = approach(s.vx, 0, 0.45 * G, dt);
    s.vy = 0;
    s.pitch = expApproach(s.pitch, 0.02, 0.35, dt);
    s.y = expApproach(s.y, 1.5, 0.2, dt);
  }
  s.x += s.vx * dt;
  s.airspeed = Math.abs(s.vx);
  for (const e of s.engines) {
    e.mode = 'off';
    e.fire = null;
    e.n = expApproach(e.n, 0, 1.5, dt);
  }
  s.thrust = 0;
  s.spoilers = 0;
  s.stall = 0;
  s.buffet = 0;
  s.radioAlt = Math.max(0, s.y - 1.5);
  s.tailContact = false;
  for (const leg of s.legs) {
    leg.contact = false;
    leg.load = 0;
    leg.slip = 0;
    leg.compression = 0;
  }
}

/**
 * Advance the aircraft one fixed step: systems, aerodynamics, thrust, gear and
 * airframe contacts, then semi-implicit Euler integration of the rigid body.
 */
export function stepAircraft(
  s: AircraftState,
  cmd: PilotCommands,
  wind: WindField | null,
  dt: number,
  events: SimEvent[],
): void {
  s.t += dt;
  if (s.crashed) {
    stepWreck(s, dt);
    return;
  }

  // ---- Systems -----------------------------------------------------------
  // Reverse is locked out unless the main wheels carry weight: in the air the
  // lever stops at idle.
  s.reverse = s.legs[0].contact ? clamp(cmd.reverse, 0, 1) : 0;
  s.throttle = s.reverse > 0 ? 0 : clamp(cmd.throttle, 0, 1);
  s.reverser = approach(s.reverser, s.reverse > 0 ? 1 : 0, 1 / P.engine.reverse.transitionTime, dt);
  s.brakes = approach(s.brakes, clamp(cmd.brakes, 0, 1), P.controls.brakeRate, dt);

  const maxStage = P.aero.flaps.length - 1;
  const flapSel = clamp(Math.round(cmd.flapsSelect), 0, maxStage);
  if (flapSel !== s.flapsSelect) {
    s.flapsSelect = flapSel;
    events.push({ type: 'flaps', stage: flapSel });
  }
  s.flapsStuck = s.flapsJammed && s.flapsSelect > s.flapsPos;
  if (!s.flapsStuck) s.flapsPos = approach(s.flapsPos, s.flapsSelect, 1 / P.aero.flapStageTime, dt);

  const weightOnWheels = s.legs.some((l) => l.contact);
  if (cmd.gearDown !== s.gearDown) {
    s.gearDown = cmd.gearDown;
    events.push({ type: 'gear', what: 'moving' });
  }
  if (cmd.gearAlternate && s.gearDown && s.gearPos < 1 && !s.gearAlternate) {
    s.gearAlternate = true;
    events.push({ type: 'gear', what: 'moving' });
  }
  const gearTarget = s.gearDown || s.gearAlternate || weightOnWheels ? 1 : 0;
  s.gearStuck = s.gearJammed && !s.gearAlternate && gearTarget > s.gearPos;
  const prevGear = s.gearPos;
  const extendTime = s.gearAlternate ? P.gear.alternateExtendTime : P.gear.extendTime;
  const gearRate = 1 / (gearTarget > s.gearPos ? extendTime : P.gear.retractTime);
  if (!s.gearStuck) s.gearPos = approach(s.gearPos, gearTarget, gearRate, dt);
  if (prevGear < 1 && s.gearPos >= 1) events.push({ type: 'gear', what: 'lockedDown' });
  if (prevGear > 0 && s.gearPos <= 0) events.push({ type: 'gear', what: 'lockedUp' });

  if (s.engineFailure && s.radioAlt > P.engine.failureMinHeight) {
    s.engineFailure.delay -= dt;
    if (s.engineFailure.delay <= 0) {
      failEngine(s.engines[s.engineFailure.engine], s.engineFailure.fault, events);
      s.engineFailure = null;
    }
  }
  for (const e of s.engines) {
    stepEngine(e, s.throttle, s.reverse, s.airspeed, cmd, dt, events);
    if ((e.fire ?? 0) > P.engine.fireLimitSeconds) {
      crash(s, 'ENGINE FIRE', events);
      return;
    }
  }

  s.stick = clamp(cmd.stick, -1, 1);
  if (!weightOnWheels && Math.abs(s.stick) > 0.02) {
    s.trim = clamp(s.trim + s.stick * P.pitch.autoTrimRate * dt, -P.pitch.trimLimit, P.pitch.trimLimit);
  }
  s.elevator = approach(s.elevator, clamp(s.trim + s.stick, -1, 1), P.pitch.elevatorRate, dt);

  const mainOnGround = s.legs[0].contact;
  const spoilersArmed =
    mainOnGround && s.throttle <= P.spoilers.maxThrottle && s.vx > P.spoilers.minSpeedKt * KT;
  s.spoilers = approach(s.spoilers, spoilersArmed ? 1 : 0, P.spoilers.deployRate, dt);

  // ---- Aerodynamics --------------------------------------------------------
  const c = Math.cos(s.pitch);
  const sn = Math.sin(s.pitch);
  const w = wind ? wind.sample(s.t, s.x, Math.max(0, s.y)) : { wx: 0, wy: 0 };
  const avx = s.vx - w.wx;
  const avy = s.vy - w.wy;
  const V = Math.hypot(avx, avy);
  const gamma = V > 1 ? Math.atan2(avy, avx) : s.pitch;
  const alpha = wrapAngle(s.pitch - gamma);
  const rho = airDensity(s.y);
  const q = 0.5 * rho * V * V;

  const aero = aeroCoefficients({
    alpha,
    flapPos: s.flapsPos,
    gearPos: s.gearPos,
    spoilers: s.spoilers,
    wingHeight: s.y + P.airframe.wingHeight * c,
    elevator: s.elevator,
    pitchRate: s.pitchRate,
    airspeed: V,
  });

  const S = P.airframe.wingArea;
  const lift = q * S * aero.cl;
  const windmilling = s.engines.filter(isWindmilling).length;
  const drag = q * S * (aero.cd + P.engine.windmillingCd * windmilling);
  const cg = Math.cos(gamma);
  const sg = Math.sin(gamma);
  let fx = -drag * cg - lift * sg;
  let fy = -drag * sg + lift * cg;
  let m = q * S * P.airframe.meanChord * aero.cm;

  const thrust = s.engines.reduce((sum, e) => sum + engineThrust(e, V, s.y, s.reverser, weightOnWheels) / 2, 0);
  fx += thrust * c;
  fy += thrust * sn;
  m += thrust * P.pitch.thrustArm;

  if (aero.buffet > 0 && V > 20) {
    fy += (Math.random() * 2 - 1) * aero.buffet * P.buffet.forceFraction * MASS * G;
    m += (Math.random() * 2 - 1) * aero.buffet * P.buffet.torque;
  }

  // ---- Landing gear --------------------------------------------------------
  const gearCfg = P.gear;
  for (let i = 0; i < gearCfg.legs.length; i++) {
    const lc = gearCfg.legs[i];
    const leg = s.legs[i];

    if (s.gearPos <= 0.02) {
      if (leg.contact) events.push({ type: 'liftoff', leg: lc.id });
      Object.assign(leg, { contact: false, compression: 0, compressionRate: 0, load: 0, slip: 0, bottomed: false });
      leg.wheelOmega = 0;
      continue;
    }

    const ly = lc.y + (1 - s.gearPos) * lc.retractRise;
    const rx = rotX(lc.x, ly, c, sn);
    const ry = rotY(lc.x, ly, c, sn);
    const pen = -(s.y + ry);
    const pvx = s.vx - s.pitchRate * ry;
    const pvy = s.vy + s.pitchRate * rx;

    if (pen > 0) {
      if (!leg.contact) {
        leg.contact = true;
        const sink = -pvy;
        events.push({ type: 'touch', leg: lc.id, sinkRate: sink, x: s.x + rx, speed: s.vx });
        if (s.gearPos < 0.999) crash(s, 'GEAR NOT LOCKED DOWN', events);
        else if (sink > lc.collapseFpm * FPM) crash(s, lc.id === 'main' ? 'MAIN GEAR COLLAPSE' : 'NOSE GEAR COLLAPSE', events);
      }
      const compRate = -pvy;
      const spring = gearSpring(lc, pen);
      const damping = (lc.damping * compRate + lc.dampingQuadratic * compRate * Math.abs(compRate)) * (compRate < 0 ? gearCfg.reboundDamping : 1);
      leg.bottomed = spring.strut > lc.travel;
      const fn = Math.max(0, spring.force + damping);

      const paved = isOnRunwaySurface(s.x + rx);
      const rolling = paved ? gearCfg.rollingFriction : gearCfg.grassRollingFriction;
      const brakeMu = lc.braked ? s.brakes * (paved ? gearCfg.brakeFriction : gearCfg.grassBrakeFriction) : 0;
      const ff = -(rolling + brakeMu) * fn * Math.tanh(pvx / gearCfg.frictionSlipSpeed);

      fx += ff;
      fy += fn;
      m += rx * fn - ry * ff;

      leg.compression = spring.strut;
      leg.compressionRate = compRate;
      leg.load = fn;
      const spin = (gearCfg.wheelSpinUpRate * fn) / (MASS * G);
      leg.wheelOmega += (pvx / lc.wheelRadius - leg.wheelOmega) * (1 - Math.exp(-spin * dt));
      leg.slip = Math.abs(pvx - leg.wheelOmega * lc.wheelRadius);
    } else {
      if (leg.contact) {
        leg.contact = false;
        events.push({ type: 'liftoff', leg: lc.id });
      }
      leg.compression = 0;
      leg.compressionRate = 0;
      leg.load = 0;
      leg.slip = 0;
      leg.bottomed = false;
      // Bearing friction, and the brakes stop the wheels as the gear retracts.
      leg.wheelOmega *= Math.exp(-dt * (s.gearDown ? 0.15 : 3));
    }
    leg.wheelAngle += leg.wheelOmega * dt;
  }

  // ---- Airframe contacts ---------------------------------------------------
  let tailNow = false;
  for (const bp of P.body.points) {
    const rx = rotX(bp.x, bp.y, c, sn);
    const ry = rotY(bp.x, bp.y, c, sn);
    const pen = -(s.y + ry);
    if (pen <= 0) continue;
    const pvx = s.vx - s.pitchRate * ry;
    const pvy = s.vy + s.pitchRate * rx;
    if (bp.id === 'tail') {
      tailNow = true;
      if (!s.tailContact) {
        events.push({ type: 'tailstrike', sinkRate: -pvy, x: s.x + rx });
        if (-pvy > P.body.tailImpactSpeed) crash(s, 'TAIL IMPACT', events);
      }
      const fn = Math.max(0, P.body.tailStiffness * pen + P.body.tailDamping * -pvy);
      const ff = -P.body.tailFriction * fn * Math.tanh(pvx / 0.5);
      fx += ff;
      fy += fn;
      m += rx * fn - ry * ff;
    } else {
      crash(s, bodyCrashReason(s, bp.id), events);
    }
  }
  s.tailContact = tailNow;

  // ---- Integrate -----------------------------------------------------------
  s.gLoad = (-fx * sn + fy * c) / (MASS * G);
  fy -= MASS * G;
  s.vx += (fx / MASS) * dt;
  s.vy += (fy / MASS) * dt;
  s.pitchRate += (m / INERTIA) * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.pitch = wrapAngle(s.pitch + s.pitchRate * dt);

  s.airspeed = V;
  s.alpha = alpha;
  s.gamma = gamma;
  s.cl = aero.cl;
  s.stall = aero.stall;
  s.buffet = aero.buffet;
  s.thrust = thrust;
  s.groundEffect = aero.groundEffect;
  s.wind = w;
  s.radioAlt = Math.max(0, mainWheelHeight(s));
}

export const isOnGround = (s: AircraftState): boolean => s.legs.some((l) => l.contact);
