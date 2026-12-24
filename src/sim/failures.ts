import { hash01 } from '../core/random';
import type { EngineFault } from './engine';

const FAILURES = ['gear', 'flaps', 'engine', 'fire'] as const;
export type Failure = (typeof FAILURES)[number];

/** The failure on the flight with this seed, if any. `rate` is the chance of one, 0..1. */
export function rollFailure(seed: number, rate: number): Failure | null {
  if (hash01(seed, 1) >= rate) return null;
  return FAILURES[Math.floor(hash01(seed, 2) * FAILURES.length)];
}

export interface EngineFailure {
  /** Index of the engine: 0 is engine 1 (far side), 1 is engine 2 (near side). */
  engine: number;
  fault: EngineFault;
  /** Seconds of flight left before it happens. */
  delay: number;
}

/** Which engine fails, how, and when. Half of the plain failures can be relit. */
export function rollEngineFailure(seed: number, failure: Failure | null): EngineFailure | null {
  if (failure !== 'engine' && failure !== 'fire') return null;
  const relightable = hash01(seed, 4) < 0.5;
  return {
    engine: hash01(seed, 3) < 0.5 ? 0 : 1,
    fault: failure === 'fire' ? 'fire' : relightable ? 'flameout' : 'damaged',
    delay: 8 + 22 * hash01(seed, 5),
  };
}
