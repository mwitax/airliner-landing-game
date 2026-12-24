import { hash01 } from '../core/random';

/** Whether the gear jams on the flight with this seed. `rate` is the chance, 0..1. */
export function gearJams(seed: number, rate: number): boolean {
  return hash01(seed, 1) < rate;
}
