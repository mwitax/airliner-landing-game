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
 * landing or crash is over, however long that takes. A long, slow rollout is
 * kept at a lower frame rate; the player interpolates between frames.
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
  /** Index of the first thinned frame, and the spacing of thinned frames, seconds. */
  private thinStart: number | null = null;
  private thinInterval = 1 / R.thinnedHz;

  push(view: AircraftView, events: string[]): void {
    if (this.stopped) return;
    const ending = this.stopAt !== null && view.t >= this.stopAt;
    const thinned = this.touchdownT !== null && view.t - this.touchdownT > R.fullRateSeconds;
    if (thinned && !ending && view.t - this.lastKeptT < this.thinInterval - 1e-9) {
      this.pendingEvents.push(...events);
      return;
    }
    if (thinned) this.thinStart ??= this.frames.length;
    this.frames.push({ view, events: this.pendingEvents.length ? [...this.pendingEvents, ...events] : events });
    this.pendingEvents = [];
    this.lastKeptT = view.t;
    if (ending) {
      this.stopped = true;
    } else if (this.thinStart !== null && this.frames.length - this.thinStart > R.maxThinnedFrames) {
      this.halveThinned();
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

  /** Over budget: drop every other thinned frame, keeping the newest, and thin at half the rate from now on. */
  private halveThinned(): void {
    const start = this.thinStart!;
    const tail = this.frames.slice(start);
    const kept: ReplayFrame[] = [];
    let carry: string[] = [];
    tail.forEach((f, i) => {
      if (i % 2 === 0 && i !== tail.length - 1) {
        carry.push(...f.events);
        return;
      }
      kept.push(carry.length ? { view: f.view, events: [...carry, ...f.events] } : f);
      carry = [];
    });
    this.frames = this.frames.slice(0, start).concat(kept);
    this.thinInterval *= 2;
  }

  /** After a touch-and-go, go back to keeping a rolling window until the next touchdown. */
  clearTouchdown(): void {
    this.touchdownT = null;
    this.thinStart = null;
    this.thinInterval = 1 / R.thinnedHz;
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
    this.thinStart = null;
    this.thinInterval = 1 / R.thinnedHz;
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

  /** Jump to a normalized progress position in [0, 1]. */
  seek(progress: number): void {
    const p = Math.max(0, Math.min(1, progress));
    this.time = this.start + p * (this.end - this.start);
    let lo = 0;
    let hi = this.frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.frames[mid].view.t <= this.time) lo = mid;
      else hi = mid - 1;
    }
    this.cursor = lo;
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
