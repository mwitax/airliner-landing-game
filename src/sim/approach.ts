import { gameConfig } from '../config/gameConfig';
import { clamp, DEG, FPM, RAD } from '../core/math';
import type { WindSample } from './wind';

const world = gameConfig.world;
export const PAPI_HEIGHT = 0.8;

/** Cancel the wind component normal to a desired ground track, preserving airspeed. */
export function airPathAngle(track: number, airspeed: number, wind: WindSample): number {
  const normalWind = wind.wy * Math.cos(track) - wind.wx * Math.sin(track);
  return track - Math.asin(clamp(normalWind / airspeed, -1, 1));
}

/** Signed vertical speed to follow the nominal approach at the current groundspeed. */
export function glideRateFpm(groundSpeed: number): number {
  return -Math.max(0, groundSpeed) * Math.tan(world.glideSlopeDeg * DEG) / FPM;
}

/** Angles are measured at the lamps. Order runs from the runway outwards. */
export function approachLights(eyeFromThreshold: number, eyeY: number) {
  const distance = world.aimingPointM - eyeFromThreshold;
  const angle = distance > 0 ? Math.atan2(eyeY - PAPI_HEIGHT, distance) * RAD : 90;
  return {
    deviationDeg: angle - world.glideSlopeDeg,
    white: world.papiAngles.map(a => angle > a),
  };
}
