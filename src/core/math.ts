export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
/** Metres per second in one knot. */
export const KT = 0.514444;
/** Metres in one foot. */
export const FT = 0.3048;
/** Metres per second in one foot per minute. */
export const FPM = FT / 60;
/** Metres in one nautical mile. */
export const NM = 1852;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (v - a) / (b - a);

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Move `current` toward `target` by at most `rate * dt`. */
export function approach(current: number, target: number, rate: number, dt: number): number {
  const step = rate * dt;
  if (current < target) return Math.min(current + step, target);
  return Math.max(current - step, target);
}

/** Frame-rate independent exponential smoothing with time constant `tau` seconds. */
export function expApproach(current: number, target: number, tau: number, dt: number): number {
  if (tau <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

/** Wrap an angle to [-PI, PI]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

export function formatThousands(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}
