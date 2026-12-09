import { physicsConfig } from '../config/physicsConfig';
import { approach, clamp } from '../core/math';
import type { AircraftState, PilotCommands } from '../sim/aircraft';
import type { Keyboard } from './keyboard';

const C = physicsConfig.controls;

export const KEYS = {
  pitchUp: ['ArrowUp', 'KeyW'],
  pitchDown: ['ArrowDown', 'KeyS'],
  throttleUp: ['ArrowRight', 'KeyD'],
  throttleDown: ['ArrowLeft', 'KeyA'],
  brakes: ['Space', 'KeyB'],
};

/**
 * Turns held keys into smooth cockpit controls: the stick eases toward a held
 * direction and springs back, the throttle lever slides while a key is held.
 */
export class Controls {
  stick = 0;
  throttle = 0;
  brakes = 0;
  flapsSelect = 0;
  gearDown = true;
  private ignition = false;
  private cutoff = false;

  syncFrom(s: AircraftState): void {
    this.stick = 0;
    this.throttle = s.throttle;
    this.brakes = 0;
    this.flapsSelect = s.flapsSelect;
    this.gearDown = s.gearDown;
    this.ignition = false;
    this.cutoff = false;
  }

  /** Continuous controls, called every physics step. */
  update(dt: number, kb: Keyboard): void {
    const up = kb.isDown(...KEYS.pitchUp);
    const down = kb.isDown(...KEYS.pitchDown);
    const authority = kb.shift ? C.fineFactor : 1;
    const target = ((up ? 1 : 0) - (down ? 1 : 0)) * authority;
    const towardCentre = Math.abs(target) < Math.abs(this.stick) || target * this.stick < 0;
    this.stick = approach(this.stick, target, towardCentre ? C.stickReturnRate : C.stickRiseRate, dt);

    if (kb.isDown(...KEYS.throttleUp)) this.throttle += C.throttleRate * dt;
    if (kb.isDown(...KEYS.throttleDown)) this.throttle -= C.throttleRate * dt;
    this.throttle = clamp(this.throttle, 0, 1);

    this.brakes = kb.isDown(...KEYS.brakes) ? 1 : 0;
  }

  /** Discrete cockpit switches. Returns true if the key was used. */
  press(code: string, shift: boolean): boolean {
    const maxStage = physicsConfig.aero.flaps.length - 1;
    switch (code) {
      case 'KeyF':
        this.flapsSelect = clamp(this.flapsSelect + (shift ? -1 : 1), 0, maxStage);
        return true;
      case 'KeyV':
        this.flapsSelect = clamp(this.flapsSelect - 1, 0, maxStage);
        return true;
      case 'KeyG':
        this.gearDown = !this.gearDown;
        return true;
      case 'KeyI':
        if (shift) this.cutoff = true;
        else this.ignition = true;
        return true;
      case 'KeyX':
        this.throttle = 0;
        return true;
      default:
        return false;
    }
  }

  commands(): PilotCommands {
    const cmd: PilotCommands = {
      stick: this.stick,
      throttle: this.throttle,
      brakes: this.brakes,
      flapsSelect: this.flapsSelect,
      gearDown: this.gearDown,
      ignition: this.ignition,
      cutoff: this.cutoff,
    };
    this.ignition = false;
    this.cutoff = false;
    return cmd;
  }
}
