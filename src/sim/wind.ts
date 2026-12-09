import { physicsConfig } from '../config/physicsConfig';
import { clamp, KT, lerp } from '../core/math';
import { mulberry32, Noise1D } from '../core/random';

const cfg = physicsConfig.wind;

export interface WindSample {
  /** Horizontal wind, m/s. Negative blows toward -x, i.e. a headwind for an aircraft flying +x. */
  wx: number;
  /** Vertical gust, m/s. */
  wy: number;
}

export interface WindSettings {
  /** Mean headwind at the reference height, knots. Negative is a tailwind. */
  headwindKt: number;
  gustKt: number;
  turbulence: number;
}

export function randomWind(seed: number): WindSettings {
  const rnd = mulberry32(seed);
  return {
    headwindKt: Math.round(lerp(cfg.meanKt[0], cfg.meanKt[1], rnd())),
    gustKt: Math.round(lerp(cfg.gustKt[0], cfg.gustKt[1], rnd() * rnd())),
    turbulence: cfg.turbulence * lerp(0.4, 1.2, rnd()),
  };
}

/**
 * Steady wind with a logarithmic boundary layer (it weakens near the ground,
 * so airspeed bleeds off in the flare), gusts and vertical turbulence.
 */
export class WindField {
  private readonly gust: Noise1D;
  private readonly vert: Noise1D;

  constructor(
    readonly settings: WindSettings,
    seed: number,
  ) {
    this.gust = new Noise1D(seed ^ 0x51ed);
    this.vert = new Noise1D(seed ^ 0xa11ce);
  }

  /** Boundary-layer factor: 1 above the reference height, less near the ground. */
  static shear(height: number): number {
    const h = Math.max(height, 0.5);
    const f = Math.log(h / cfg.roughness) / Math.log(cfg.shearRefHeight / cfg.roughness);
    return clamp(f, 0.3, 1);
  }

  /** Current wind speed along the runway including gusts, knots (positive = headwind). */
  headwindAt(t: number, height: number): number {
    const g = this.gustFactor(t);
    return (this.settings.headwindKt + this.settings.gustKt * g) * WindField.shear(height);
  }

  private gustFactor(t: number): number {
    const n = this.gust.fractal(t / cfg.gustPeriod, 3) * 0.5 + 0.5;
    return clamp(n, 0, 1) ** 2;
  }

  sample(t: number, x: number, height: number): WindSample {
    const head = this.headwindAt(t, height) * KT;
    // Turbulence is a little stronger in the lowest few hundred feet.
    const nearGround = 1 + 0.6 * (1 - clamp(height / 150, 0, 1));
    const wy =
      this.settings.turbulence *
      nearGround *
      this.vert.fractal(t * 0.55 + x * 0.0013, 3) *
      clamp(height / 4, 0, 1);
    return { wx: -head, wy };
  }
}
