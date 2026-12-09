import { gameConfig } from '../config/gameConfig';
import { lerpView, type AircraftView } from '../sim/view';

const R = gameConfig.replay;

export interface ReplayFrame {
  view: AircraftView;
  /** Sound-worthy events that happened on this step. */
  events: string[];
}

/**
 * Keeps a rolling window of the approach and, once the wheels touch, keeps
 * everything through the rollout. Recording ends a few seconds after the
 * landing or crash is over. A long, slow rollout is kept at a lower frame
 * rate; the player interpolates between frames.
 */
export class FlightRecorder {
  frames: ReplayFrame[] = [];
  touchdownT: number | null = null;
  /** Sim time at which recording ends, once the landing or crash is over. */
  private stopAt: number | null = null;
  private stopped = false;
  private lastKeptT = -Infinity;
  /** Sound events from skipped steps, carried onto the next kept frame. */
  private pendingEvents: string[] = [];

  push(view: AircraftView, events: string[]): void {
    if (this.stopped) return;
    const sinceTouchdown = this.touchdownT === null ? null : view.t - this.touchdownT;
    const ending =
      (this.stopAt !== null && view.t >= this.stopAt) ||
      (sinceTouchdown !== null && sinceTouchdown > R.maxPostTouchdownSeconds);
    const thinned = sinceTouchdown !== null && sinceTouchdown > R.fullRateSeconds;
    if (thinned && !ending && view.t - this.lastKeptT < 1 / R.thinnedHz - 1e-9) {
      this.pendingEvents.push(...events);
      return;
    }
    this.frames.push({ view, events: this.pendingEvents.length ? [...this.pendingEvents, ...events] : events });
    this.pendingEvents = [];
    this.lastKeptT = view.t;
    if (ending) {
      this.stopped = true;
    } else if (this.touchdownT === null && this.stopAt === null) {
      const cutoff = view.t - R.preTouchdownSeconds;
      if (this.frames.length > 240 && this.frames[0].view.t < cutoff - 1) {
        const i = this.frames.findIndex((f) => f.view.t >= cutoff);
        this.frames.splice(0, Math.max(0, i));
      }
    }
  }

  markTouchdown(t: number): void {
    this.touchdownT ??= t;
  }

  /** After a touch-and-go, go back to keeping a rolling window until the next touchdown. */
  clearTouchdown(): void {
    this.touchdownT = null;
  }

  /** Keep recording a few seconds past the end of the landing or crash, then stop. */
  stopAfter(seconds: number, now: number): void {
    this.stopAt = Math.min(this.stopAt ?? Infinity, now + seconds);
  }

  reset(): void {
    this.frames = [];
    this.touchdownT = null;
    this.stopAt = null;
    this.stopped = false;
    this.lastKeptT = -Infinity;
    this.pendingEvents = [];
  }

  get hasData(): boolean {
    return this.frames.length > 60;
  }
}

/** Plays recorded frames back at a variable speed. */
export class ReplayPlayer {
  time: number;
  speed = 1;
  paused = false;
  readonly start: number;
  readonly end: number;
  private cursor = 0;

  constructor(readonly frames: ReplayFrame[]) {
    this.start = frames[0].view.t;
    this.end = frames[frames.length - 1].view.t;
    this.time = this.start;
  }

  get finished(): boolean {
    return this.time >= this.end;
  }

  get progress(): number {
    return (this.time - this.start) / Math.max(0.001, this.end - this.start);
  }

  restart(): void {
    this.time = this.start;
    this.cursor = 0;
    this.paused = false;
  }

  /** Advance playback; returns the events crossed during this advance. */
  advance(dt: number): string[] {
    if (this.paused || this.finished) return [];
    this.time = Math.min(this.end, this.time + dt * this.speed);
    const crossed: string[] = [];
    while (this.cursor < this.frames.length - 1 && this.frames[this.cursor + 1].view.t <= this.time) {
      this.cursor++;
      crossed.push(...this.frames[this.cursor].events);
    }
    return crossed;
  }

  view(): AircraftView {
    const a = this.frames[this.cursor];
    const b = this.frames[Math.min(this.cursor + 1, this.frames.length - 1)];
    const span = b.view.t - a.view.t;
    const t = span > 0 ? (this.time - a.view.t) / span : 0;
    return lerpView(a.view, b.view, Math.max(0, Math.min(1, t)));
  }
}

/** A light copy of the best landing, drawn as a ghost on later approaches. */
export interface GhostData {
  score: number;
  grade: string;
  runwayId: string;
  /** Samples relative to the runway threshold. */
  samples: { x: number; y: number; pitch: number; gearPos: number; flapsPos: number }[];
}

export function ghostFromFrames(frames: ReplayFrame[], threshold: number, runwayId: string, score: number, grade: string): GhostData {
  const samples: GhostData['samples'] = [];
  let nextT = -Infinity;
  for (const f of frames) {
    if (f.view.t < nextT) continue;
    nextT = f.view.t + 1 / R.ghostSampleHz;
    const v = f.view;
    samples.push({ x: v.x - threshold, y: v.y, pitch: v.pitch, gearPos: v.gearPos, flapsPos: v.flapsPos });
  }
  return { score, grade, runwayId, samples };
}

export function loadGhost(): GhostData | null {
  try {
    const raw = localStorage.getItem(R.storageKey);
    return raw ? (JSON.parse(raw) as GhostData) : null;
  } catch {
    return null;
  }
}

export function saveGhost(g: GhostData): void {
  try {
    localStorage.setItem(R.storageKey, JSON.stringify(g));
  } catch {
    // Storage full or blocked: the ghost just will not persist.
  }
}

/** Ghost pose at a given distance past the threshold (samples are in x order). */
export function ghostPoseAt(g: GhostData, relX: number): GhostData['samples'][number] | null {
  const s = g.samples;
  if (s.length < 2 || relX < s[0].x || relX > s[s.length - 1].x) return null;
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].x <= relX) lo = mid;
    else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const t = b.x === a.x ? 0 : (relX - a.x) / (b.x - a.x);
  return {
    x: relX,
    y: a.y + (b.y - a.y) * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
    gearPos: b.gearPos,
    flapsPos: a.flapsPos + (b.flapsPos - a.flapsPos) * t,
  };
}
