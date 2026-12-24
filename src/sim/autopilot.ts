import { gameConfig, type RunwayDef } from '../config/gameConfig';
import { clamp, DEG, KT } from '../core/math';
import { vref } from './aero';
import { needsSecuring } from './engine';
import type { AircraftState, PilotCommands } from './aircraft';

/**
 * A simple approach-and-landing autopilot. It flies the menu's attract mode
 * and the automated landing tests; it is not available to the player.
 */
export class Autopilot {
  private speedIntegral = 0;
  private touchdownTime: number | null = null;

  constructor(private readonly runway: RunwayDef) {}

  update(s: AircraftState, dt: number): PilotCommands {
    const aimX = this.runway.threshold + gameConfig.world.aimingPointM;
    const dist = aimX - s.x;
    const slope = gameConfig.world.glideSlopeDeg * DEG;
    const onGround = s.legs[0].contact || s.legs[1].contact;

    const gearDown = dist < 6500 || onGround;
    const flapsSelect = dist < 5500 || onGround ? 2 : 1;
    const landingFlaps = s.flapsStuck || (flapsSelect === 2 && s.flapsPos > 1.6);
    const targetSpeed = landingFlaps ? vref(s.flapsStuck ? s.flapsPos : 2) + 5 * KT : 150 * KT;

    const cmd: PilotCommands = {
      stick: 0,
      throttle: s.throttle,
      reverse: 0,
      brakes: 0,
      flapsSelect,
      gearDown,
      gearAlternate: s.gearStuck,
      ignition: false,
      cutoff: false,
      engineSecure: s.engines.some(needsSecuring),
    };

    if (onGround) {
      this.touchdownTime ??= s.t;
      const since = s.t - this.touchdownTime;
      // Hold the nose off briefly, then lower it gently and brake once it is down.
      // Full reverse once the nose is down, back to idle reverse by 60 kt.
      const targetPitch = since < 1.5 ? Math.max(0, s.pitch - 0.02) : 0;
      cmd.stick = clamp(2.0 * (targetPitch - s.pitch) - 1.2 * s.pitchRate, -0.6, 0.6);
      cmd.throttle = 0;
      const noseDown = s.legs[1].contact && since > 2;
      cmd.brakes = noseDown ? 0.8 : 0;
      cmd.reverse = noseDown && s.vx > 2 ? (s.vx > 60 * KT ? 1 : 0.05) : 0;
      return cmd;
    }

    const h = s.radioAlt;
    let gammaTarget: number;
    if (h < 15) {
      // Flare: aim for a sink rate that shrinks with height.
      const vsTarget = -(0.25 + 0.105 * h);
      gammaTarget = Math.asin(clamp(vsTarget / Math.max(s.airspeed, 30), -0.2, 0.2));
      cmd.throttle = h < 8 ? 0 : Math.max(0, s.throttle - dt * 0.7);
    } else {
      const glideAlt = Math.max(0, dist) * Math.tan(slope);
      const correction = clamp((glideAlt - h) * 0.004, -2.5 * DEG, 2.5 * DEG);
      gammaTarget = -slope + correction;
      const speedErr = targetSpeed - s.airspeed;
      this.speedIntegral = clamp(this.speedIntegral + speedErr * dt, -40, 40);
      cmd.throttle = clamp(0.3 + 0.08 * speedErr + 0.01 * this.speedIntegral, 0, 1);
    }

    const pitchTarget = clamp(gammaTarget + s.alpha, -6 * DEG, 8 * DEG);
    cmd.stick = clamp(4.0 * (pitchTarget - s.pitch) - 1.4 * s.pitchRate, -1, 1);
    return cmd;
  }
}
