import { physicsConfig } from '../config/physicsConfig';
import { approach, clamp } from '../core/math';
import type { AircraftState, PilotCommands } from '../sim/aircraft';
import type { Keyboard } from './keyboard';

const C = physicsConfig.controls;

/** The parts of the keyboard the controls read. */
export type KeyState = Pick<Keyboard, 'isDown' | 'shift'>;

export const KEYS = {
  // The aircraft faces right: back (left) raises the nose, forward lowers it.
  pitchUp: ['ArrowLeft', 'KeyA'],
  pitchDown: ['ArrowRight', 'KeyD'],
  throttleUp: ['ArrowUp', 'KeyW'],
  throttleDown: ['ArrowDown', 'KeyS'],
  brakes: ['Space', 'KeyB'],
};

/**
 * Turns held keys into smooth cockpit controls: the stick eases toward a held
 * direction and springs back, the throttle lever slides while a key is held.
 *
 * The lever has an idle gate. Pulling it back stops at idle; with the main
 * wheels on the ground, a fresh pull goes on into reverse.
 */
export class Controls {
  stick = 0;
  throttle = 0;
  /** Lever travel past idle into reverse, 0..1. */
  reverse = 0;
  brakes = 0;
  flapsSelect = 0;
  gearDown = true;
  private gearAlternate = false;
  private ignition = false;
  private cutoff = false;
  private engineSecure = false;
  /** The lever is held against the idle gate; reverse needs the key released and pressed again. */
  private gated = false;

  syncFrom(s: AircraftState): void {
    this.stick = 0;
    this.throttle = s.throttle;
    this.reverse = 0;
    this.gated = false;
    this.brakes = 0;
    this.flapsSelect = s.flapsSelect;
    this.gearDown = s.gearDown;
    this.gearAlternate = false;
    this.ignition = false;
    this.cutoff = false;
    this.engineSecure = false;
  }

  /** Continuous controls, called every physics step. `onGround` is weight on the main wheels. */
  update(dt: number, kb: KeyState, onGround: boolean): void {
    const up = kb.isDown(...KEYS.pitchUp);
    const down = kb.isDown(...KEYS.pitchDown);
    const authority = kb.shift ? C.fineFactor : 1;
    const target = ((up ? 1 : 0) - (down ? 1 : 0)) * authority;
    const towardCentre = Math.abs(target) < Math.abs(this.stick) || target * this.stick < 0;
    this.stick = approach(this.stick, target, towardCentre ? C.stickReturnRate : C.stickRiseRate * authority, dt);

    const more = kb.isDown(...KEYS.throttleUp);
    const less = kb.isDown(...KEYS.throttleDown);
    // Off the ground the reverse lockout holds the lever at idle.
    if (!onGround) this.reverse = 0;
    if (!less) this.gated = false;
    else if (!onGround) this.gated = true;

    if (more && !less) {
      if (this.reverse > 0) this.reverse = Math.max(0, this.reverse - C.reverseRate * dt);
      else this.throttle = Math.min(1, this.throttle + C.throttleRate * dt);
    } else if (less && !more) {
      if (this.throttle > 0) {
        this.throttle = Math.max(0, this.throttle - C.throttleRate * dt);
        if (this.throttle === 0) this.gated = true;
      } else if (onGround && !this.gated) {
        this.reverse = Math.min(1, this.reverse + C.reverseRate * dt);
      }
    }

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
      case 'KeyE':
        this.gearAlternate = true;
        return true;
      case 'KeyI':
        if (shift) this.cutoff = true;
        else this.ignition = true;
        return true;
      case 'KeyR':
        this.engineSecure = true;
        return true;
      case 'KeyX':
        // Same as pulling back to the gate: reverse needs a fresh press of the key.
        this.throttle = 0;
        this.reverse = 0;
        this.gated = true;
        return true;
      default:
        return false;
    }
  }

  commands(): PilotCommands {
    const cmd: PilotCommands = {
      stick: this.stick,
      throttle: this.throttle,
      reverse: this.reverse,
      brakes: this.brakes,
      flapsSelect: this.flapsSelect,
      gearDown: this.gearDown,
      gearAlternate: this.gearAlternate,
      ignition: this.ignition,
      cutoff: this.cutoff,
      engineSecure: this.engineSecure,
    };
    this.gearAlternate = false;
    this.ignition = false;
    this.cutoff = false;
    this.engineSecure = false;
    return cmd;
  }
}
