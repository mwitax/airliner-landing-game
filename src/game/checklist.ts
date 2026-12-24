import { physicsConfig } from '../config/physicsConfig';
import { KT } from '../core/math';
import { vref } from '../sim/aero';
import { needsSecuring } from '../sim/engine';
import type { AircraftView } from '../sim/view';

export type ChecklistId = 'gear' | 'flaps' | 'engine' | 'fire';

export interface Checklist {
  title: string;
  items: { text: string; done: boolean }[];
}

/** The checklist for a failure that needs action now, if any. */
export function checklistNeeded(v: AircraftView): ChecklistId | null {
  if (v.engines.some((e) => e.fire !== null)) return 'fire';
  if (v.engines.some(needsSecuring)) return 'engine';
  if (v.gearStuck) return 'gear';
  if (v.flapsStuck) return 'flaps';
  return null;
}

/** Flap stage to plan the landing for: full, unless a failure calls for less. */
export function landingFlaps(v: AircraftView): number {
  if (v.flapsStuck) return v.flapsPos;
  const oneEngine = v.engines.some((e) => e.mode === 'running') && v.engines.some((e) => e.mode !== 'running');
  return oneEngine && v.flapsSelect < 2 ? 1 : physicsConfig.aero.flaps.length - 1;
}

/** Items tick themselves off from the state of the aircraft. */
export function buildChecklist(id: ChecklistId, v: AircraftView): Checklist {
  const dead = v.engines.find((e) => e.mode !== 'running');
  const gearDown = { text: 'Gear down and locked (G)', done: v.gearPos >= 1 };
  const landOnOne = [{ text: 'Flaps 1 for landing (F)', done: v.flapsSelect === 1 }, gearDown];
  switch (id) {
    case 'gear':
      return {
        title: 'GEAR JAMMED',
        items: [
          { text: 'Gear lever down (G)', done: v.gearDown },
          { text: `Alternate extension (E), ${physicsConfig.gear.alternateExtendTime} s`, done: v.gearAlternate },
          { text: 'Gear down and locked', done: v.gearPos >= 1 },
        ],
      };
    case 'flaps': {
      const ref = Math.round(vref(landingFlaps(v)) / KT);
      const over = Math.round(v.airspeed / KT) - ref;
      return {
        title: 'FLAPS JAMMED',
        items: [gearDown, { text: `Slow to REF ${ref}, no less`, done: over >= 0 && over <= 10 }],
      };
    }
    case 'engine':
      return {
        title: 'ENGINE OUT',
        items: [
          { text: 'Try a relight (I), optional', done: !dead || dead.relightTried || dead.feathered },
          { text: 'If still dead, feather it (R)', done: !dead || dead.feathered },
          ...(dead ? landOnOne : []),
        ],
      };
    case 'fire':
      return {
        title: 'ENGINE FIRE',
        items: [
          {
            text: `Extinguish (R) within ${physicsConfig.engine.fireLimitSeconds} s`,
            done: v.engines.every((e) => e.fire === null),
          },
          ...landOnOne,
        ],
      };
  }
}
