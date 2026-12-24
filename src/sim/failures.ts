import { hash01 } from '../core/random';

const FAILURES = ['gear', 'flaps'] as const;
export type Failure = (typeof FAILURES)[number];

/** The failure on the flight with this seed, if any. `rate` is the chance of one, 0..1. */
export function rollFailure(seed: number, rate: number): Failure | null {
  if (hash01(seed, 1) >= rate) return null;
  return FAILURES[Math.floor(hash01(seed, 2) * FAILURES.length)];
}
