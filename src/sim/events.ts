export type LegId = 'main' | 'nose';

/** Things the simulation reports to the game, audio and effects as they happen. */
export type SimEvent =
  | { type: 'touch'; leg: LegId; sinkRate: number; x: number; speed: number }
  | { type: 'liftoff'; leg: LegId }
  | { type: 'tailstrike'; sinkRate: number; x: number }
  | { type: 'crash'; reason: string; x: number; speed: number }
  | { type: 'gear'; what: 'moving' | 'lockedDown' | 'lockedUp' }
  | { type: 'flaps'; stage: number }
  | { type: 'engine'; what: 'starter' | 'lightoff' | 'shutdown' | 'failed' };
