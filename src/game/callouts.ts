import { physicsConfig } from '../config/physicsConfig';
import { FPM, FT, KT } from '../core/math';
import { flapParams, stallSpeed } from '../sim/aero';
import { needsSecuring } from '../sim/engine';
import type { AircraftView } from '../sim/view';

export interface Callout {
  text: string;
  /** What the synthetic voice says (spelled for clarity). */
  speech: string;
  urgent: boolean;
}

const ALTITUDE_CALLOUTS: [number, string, string][] = [
  [500, '500', 'five hundred'],
  [100, '100', 'one hundred'],
  [50, '50', 'fifty'],
  [40, '40', 'forty'],
  [30, '30', 'thirty'],
  [20, '20', 'twenty'],
  [10, '10', 'ten'],
];

/** Radio-altitude callouts and GPWS voice warnings, like an airliner's. */
export class CalloutSystem {
  private armed = new Set<number>();
  /** Radio altitude on the previous update; null until the first one, which never counts as a crossing. */
  private lastFt: number | null = null;
  private retardAt = -Infinity;
  private warnAt = new Map<string, number>();

  reset(): void {
    this.armed = new Set(ALTITUDE_CALLOUTS.map((c) => c[0]));
    this.lastFt = null;
    this.retardAt = -Infinity;
    this.warnAt.clear();
  }

  constructor() {
    this.reset();
  }

  update(v: AircraftView): Callout[] {
    const out: Callout[] = [];
    if (v.crashed) return out;
    const ft = v.radioAlt / FT;
    const onGround = v.legContact.some(Boolean);
    // A replay can start part-way down: its first frame is not a crossing.
    const lastFt = this.lastFt ?? ft;

    for (const [h, text, speech] of ALTITUDE_CALLOUTS) {
      if (this.armed.has(h) && lastFt > h && ft <= h && v.vy < 0 && !onGround) {
        this.armed.delete(h);
        out.push({ text, speech, urgent: h <= 50 });
      } else if (!this.armed.has(h) && ft > h * 1.3 + 15) {
        this.armed.add(h);
      }
    }
    this.lastFt = ft;

    // "Retard" below 15 ft until the thrust levers are at idle, without clobbering an altitude callout on the same step.
    if (out.length === 0 && ft < 15 && !onGround && v.throttle > 0.1 && v.vy < 0 && v.gearPos > 0.99 && v.t - this.retardAt > 1.3) {
      this.retardAt = v.t;
      out.push({ text: 'RETARD', speech: 'retard', urgent: true });
    }

    const warn = (key: string, text: string, speech: string, every: number) => {
      const last = this.warnAt.get(key) ?? -Infinity;
      if (v.t - last > every) {
        this.warnAt.set(key, v.t);
        out.push({ text, speech, urgent: true });
      }
    };

    if (v.engines.some((e) => e.fire !== null)) warn('fire', 'ENGINE FIRE', 'engine fire', 6);

    const vsFpm = v.vy / FPM;
    if (!onGround && ft < 2500 && ft > 30) {
      // Simplified GPWS mode 1: the allowed sink rate shrinks close to the ground.
      const limit = 1000 + ft * 1.1;
      if (-vsFpm > limit * 1.35) warn('pullup', 'PULL UP', 'pull up', 1.6);
      else if (-vsFpm > limit) warn('sink', 'SINK RATE', 'sink rate', 2.5);
    }
    if (!onGround && ft < 500 && ft > 20 && v.gearPos < 1 && v.vy < 0 && v.airspeed < 190 * KT) {
      warn('gear', 'TOO LOW GEAR', 'too low, gear', 3);
    } else if (!onGround && ft < 245 && ft > 20 && v.gearPos >= 1 && v.flapsPos < 0.9 && !v.flapsStuck && v.vy < 0) {
      warn('flaps', 'TOO LOW FLAPS', 'too low, flaps', 3);
    }
    return out;
  }
}

export interface Warning {
  text: string;
  level: 'red' | 'amber';
}

/** Master caution and warning lights for the HUD. */
export function activeWarnings(v: AircraftView): Warning[] {
  const w: Warning[] = [];
  if (v.crashed) return w;
  const onGround = v.legContact.some(Boolean);
  const stallWarn = v.alpha > flapParams(v.flapsPos).stallAlpha - physicsConfig.limits.stallWarningMargin;
  if (!onGround && v.airspeed > 20 && stallWarn) w.push({ text: 'STALL', level: 'red' });
  if (v.airspeed > physicsConfig.limits.vmoKt * KT) w.push({ text: 'OVERSPEED', level: 'red' });
  if (v.flapsPos > 0.05 && v.airspeed > flapParams(Math.ceil(v.flapsPos - 0.05)).maxSpeedKt * KT) {
    w.push({ text: 'FLAP OVERSPEED', level: 'amber' });
  }
  if (v.gearPos > 0.05 && v.airspeed > physicsConfig.gear.maxExtendedSpeedKt * KT) w.push({ text: 'GEAR OVERSPEED', level: 'amber' });
  if (v.flapsStuck) w.push({ text: 'FLAPS JAMMED', level: 'amber' });
  if (v.gearStuck) w.push({ text: 'GEAR JAMMED', level: 'red' });
  if (v.tailContact) w.push({ text: 'TAILSTRIKE', level: 'red' });
  if (v.engines.every((e) => e.mode === 'off')) w.push({ text: 'ENGINES OFF', level: onGround ? 'amber' : 'red' });
  v.engines.forEach((e, i) => {
    if (needsSecuring(e)) w.push({ text: `ENG ${i + 1} ${e.fire !== null ? 'FIRE' : 'OUT'}`, level: 'red' });
  });
  if (v.engines.some((e) => e.mode === 'starting')) w.push({ text: 'ENGINE START', level: 'amber' });
  if (!onGround && v.airspeed < stallSpeed(v.flapsPos) * 1.1 && v.airspeed > 20 && !stallWarn) {
    w.push({ text: 'SPEED', level: 'amber' });
  }
  return w;
}
