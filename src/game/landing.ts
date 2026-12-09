import { gameConfig, runwayNear, type RunwayDef } from '../config/gameConfig';
import { FPM, KT, RAD } from '../core/math';
import { vref } from '../sim/aero';
import type { AircraftState } from '../sim/aircraft';
import type { SimEvent } from '../sim/events';
import { gradeLanding, type LandingMetrics, type LandingResult, type TouchdownData } from './grading';

const g = gameConfig.grading;

export type LandingPhase = 'airborne' | 'landing' | 'done';

/** Watches the aircraft through touchdown and rollout and grades the landing. */
export class LandingMonitor {
  phase: LandingPhase = 'airborne';
  /** Only grade a landing once the aircraft has been flying. */
  armed: boolean;
  metrics: LandingMetrics = LandingMonitor.emptyMetrics();
  result: LandingResult | null = null;
  /** Shown briefly when the aircraft touched down and climbed away. */
  touchAndGo = false;

  private runway: RunwayDef | null = null;
  private airborneSince: number | null = null;
  private bouncing = false;

  constructor(armed: boolean) {
    this.armed = armed;
  }

  static emptyMetrics(): LandingMetrics {
    return {
      touchdown: null,
      bounces: 0,
      peakG: 1,
      noseSinkFpm: null,
      tailstrike: false,
      bottomed: false,
      rolloutM: null,
      failure: null,
      destroyed: false,
    };
  }

  onEvent(e: SimEvent, s: AircraftState): void {
    if (this.phase === 'done') return;

    if (e.type === 'crash') {
      this.metrics.failure = e.reason;
      this.metrics.destroyed = true;
      this.finish();
      return;
    }
    if (!this.armed) return;

    if (e.type === 'touch') {
      const sinkFpm = Math.max(0, e.sinkRate / FPM);
      if (!this.metrics.touchdown) {
        this.phase = 'landing';
        this.touchAndGo = false;
        this.runway = runwayNear(e.x);
        const td: TouchdownData = {
          t: s.t,
          runwayId: this.runway?.id ?? null,
          distance: this.runway ? e.x - this.runway.threshold : 0,
          sinkFpm,
          pitchDeg: s.pitch * RAD,
          airspeedKt: s.airspeed / KT,
          vrefKt: vref(s.flapsPos) / KT,
          firstLeg: e.leg,
        };
        this.metrics.touchdown = td;
        if (!this.runway) this.metrics.failure = 'OFF-AIRPORT LANDING';
        else if (td.distance < 0) this.metrics.failure = 'LANDED SHORT';
      } else if (e.leg === 'main' && this.bouncing) {
        this.metrics.bounces++;
        this.bouncing = false;
      }
      if (e.leg === 'nose' && this.metrics.noseSinkFpm === null) this.metrics.noseSinkFpm = sinkFpm;
    } else if (e.type === 'tailstrike') {
      this.metrics.tailstrike = true;
    }
  }

  update(s: AircraftState): void {
    if (this.phase === 'done') return;
    if (!this.armed) {
      if (s.radioAlt > 15) this.armed = true;
      return;
    }
    const td = this.metrics.touchdown;
    if (!td) return;

    const since = s.t - td.t;
    if (since < 3) this.metrics.peakG = Math.max(this.metrics.peakG, s.gLoad);
    if (s.legs.some((l) => l.bottomed)) this.metrics.bottomed = true;

    const mainsDown = s.legs[0].contact;
    if (!mainsDown) {
      this.airborneSince ??= s.t;
      if (s.t - this.airborneSince > g.bounceTime && s.radioAlt > 0.15) this.bouncing = true;
      if (s.radioAlt > g.touchAndGoHeight) this.resetForTouchAndGo();
      return;
    }
    this.airborneSince = null;

    const rwy = this.runway;
    if (rwy && s.x > rwy.threshold + rwy.length + 30 && !this.metrics.failure) {
      this.metrics.failure = 'RUNWAY OVERRUN';
    }
    if (Math.abs(s.vx) < g.stoppedSpeed) {
      this.metrics.rolloutM = rwy ? s.x - (rwy.threshold + td.distance) : null;
      this.finish();
    }
  }

  private resetForTouchAndGo(): void {
    this.metrics = LandingMonitor.emptyMetrics();
    this.phase = 'airborne';
    this.runway = null;
    this.bouncing = false;
    this.airborneSince = null;
    this.touchAndGo = true;
  }

  private finish(): void {
    this.phase = 'done';
    this.result = gradeLanding(this.metrics);
  }

  /** Quick verdict shown the moment the mains touch. */
  touchdownFlash(): { grade: string; detail: string } | null {
    const td = this.metrics.touchdown;
    if (!td) return null;
    const preview = gradeLanding({ ...this.metrics, rolloutM: null });
    return { grade: preview.title, detail: `${Math.round(td.sinkFpm)} fpm · ${td.pitchDeg.toFixed(1)}°` };
  }
}
