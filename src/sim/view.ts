import { lerp, wrapAngle } from '../core/math';
import type { AircraftState } from './aircraft';
import type { EngineState } from './engine';

/**
 * Everything needed to draw and hear the aircraft at one instant. The live
 * game and the replay both render from this, so they look identical.
 */
export interface AircraftView {
  t: number;
  x: number;
  y: number;
  pitch: number;
  vx: number;
  vy: number;
  airspeed: number;
  alpha: number;
  gamma: number;
  stick: number;
  elevator: number;
  throttle: number;
  reverse: number;
  /** Propeller blade position: 0 forward pitch .. 1 full reverse pitch. */
  reverser: number;
  thrust: number;
  engines: EngineState[];
  flapsSelect: number;
  flapsPos: number;
  flapsStuck: boolean;
  gearDown: boolean;
  gearPos: number;
  gearStuck: boolean;
  gearAlternate: boolean;
  spoilers: number;
  brakes: number;
  legComp: number[];
  legContact: boolean[];
  legLoad: number[];
  wheelAngle: number[];
  slip: number[];
  tailContact: boolean;
  crashed: string | null;
  stall: number;
  buffet: number;
  radioAlt: number;
  gLoad: number;
  windX: number;
  windY: number;
}

export function viewFromState(s: AircraftState): AircraftView {
  return {
    t: s.t,
    x: s.x,
    y: s.y,
    pitch: s.pitch,
    vx: s.vx,
    vy: s.vy,
    airspeed: s.airspeed,
    alpha: s.alpha,
    gamma: s.gamma,
    stick: s.stick,
    elevator: s.elevator,
    throttle: s.throttle,
    reverse: s.reverse,
    reverser: s.reverser,
    thrust: s.thrust,
    engines: s.engines.map((e) => ({ ...e })),
    flapsSelect: s.flapsSelect,
    flapsPos: s.flapsPos,
    flapsStuck: s.flapsStuck,
    gearDown: s.gearDown,
    gearPos: s.gearPos,
    gearStuck: s.gearStuck,
    gearAlternate: s.gearAlternate,
    spoilers: s.spoilers,
    brakes: s.brakes,
    legComp: s.legs.map((l) => l.compression),
    legContact: s.legs.map((l) => l.contact),
    legLoad: s.legs.map((l) => l.load),
    wheelAngle: s.legs.map((l) => l.wheelAngle),
    slip: s.legs.map((l) => l.slip),
    tailContact: s.tailContact,
    crashed: s.crashed,
    stall: s.stall,
    buffet: s.buffet,
    radioAlt: s.radioAlt,
    gLoad: s.gLoad,
    windX: s.wind.wx,
    windY: s.wind.wy,
  };
}

const lerpArr = (a: number[], b: number[], t: number) => a.map((v, i) => lerp(v, b[i], t));

/** Blend two views for smooth rendering between physics steps. Discrete fields come from `b`. */
export function lerpView(a: AircraftView, b: AircraftView, t: number): AircraftView {
  return {
    ...b,
    t: lerp(a.t, b.t, t),
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    pitch: a.pitch + wrapAngle(b.pitch - a.pitch) * t,
    vx: lerp(a.vx, b.vx, t),
    vy: lerp(a.vy, b.vy, t),
    airspeed: lerp(a.airspeed, b.airspeed, t),
    alpha: lerp(a.alpha, b.alpha, t),
    elevator: lerp(a.elevator, b.elevator, t),
    engines: b.engines.map((e, i) => ({ ...e, n: lerp(a.engines[i].n, e.n, t) })),
    reverser: lerp(a.reverser, b.reverser, t),
    flapsPos: lerp(a.flapsPos, b.flapsPos, t),
    gearPos: lerp(a.gearPos, b.gearPos, t),
    spoilers: lerp(a.spoilers, b.spoilers, t),
    legComp: lerpArr(a.legComp, b.legComp, t),
    wheelAngle: lerpArr(a.wheelAngle, b.wheelAngle, t),
    radioAlt: lerp(a.radioAlt, b.radioAlt, t),
  };
}
