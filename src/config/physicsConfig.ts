import { DEG } from '../core/math';

/**
 * Every number that shapes how the aircraft flies, rolls and lands.
 *
 * Units are SI (metres, kilograms, seconds, newtons, radians) unless the
 * name says otherwise: `Kt` knots, `Fpm` feet per minute, `Deg` degrees.
 *
 * Body frame: x points forward along the fuselage, y points up through
 * the roof, origin at the centre of gravity. Pitch is positive nose-up.
 */

export interface FlapStage {
  label: string;
  /** Visual deflection of the flap surface. */
  deflectionDeg: number;
  /** Lift coefficient at zero angle of attack. */
  cl0: number;
  /** Angle of attack at which the wing stalls. */
  stallAlpha: number;
  /** Extra parasitic drag coefficient. */
  cd0: number;
  /** Extra pitching moment coefficient (negative pitches the nose down). */
  cm0: number;
  /** Maximum speed with this stage extended (VFE), knots. */
  maxSpeedKt: number;
}

export interface GearLegConfig {
  id: 'main' | 'nose';
  /** Bottom of the tyre with the strut fully extended, body frame, metres from the CG. */
  x: number;
  y: number;
  /**
   * Oleo gas spring: force = gasForce · ((gasLength / (gasLength - x))^polytropic - 1).
   * Soft for small strokes, stiffening sharply toward full compression.
   */
  gasForce: number;
  gasLength: number;
  polytropic: number;
  /** Tyre vertical stiffness, in series with the oleo, N/m. */
  tyreStiffness: number;
  /** Stiffness used when the strut bottoms out, N/m. */
  stiffness: number;
  /** Oleo damping: linear N/(m/s) plus quadratic N/(m/s)², like an orifice. */
  damping: number;
  dampingQuadratic: number;
  /** Usable strut travel before it bottoms out, metres. */
  travel: number;
  wheelRadius: number;
  braked: boolean;
  /** Sink rate at the wheel (ft/min) on first contact that breaks this leg. */
  collapseFpm: number;
  /** How far the wheel sits above its down position when fully retracted, metres. */
  retractRise: number;
}

export interface BodyPointConfig {
  id: 'tail' | 'belly' | 'bellyFwd' | 'nose' | 'prop';
  x: number;
  y: number;
}

export const physicsConfig = {
  sim: {
    /** Physics steps per second. */
    hz: 120,
    /** Most physics steps run for one rendered frame before time is dropped. */
    maxStepsPerFrame: 10,
  },

  environment: {
    gravity: 9.81,
    seaLevelDensity: 1.225,
  },

  airframe: {
    /** Typical landing weight of a 70-seat twin turboprop. */
    mass: 20000,
    /** Pitch moment of inertia, kg·m². Lower is twitchier. */
    pitchInertia: 4.0e5,
    wingArea: 61,
    wingSpan: 27,
    meanChord: 2.3,
    /** Oswald span efficiency, used for induced drag. */
    oswald: 0.8,
    /** Wing height above the CG (high wing), used for ground effect. */
    wingHeight: 1.6,
  },

  aero: {
    /** Lift curve slope per radian for the finite wing. */
    liftSlope: 5.4,
    /** Fraction of peak lift lost once the stall is fully developed. */
    stallLiftLoss: 0.32,
    /** Angle range over which lift falls away after the break. */
    stallBreakWidth: 5 * DEG,
    /** Buffet starts this far below the stall angle. */
    buffetOnset: 2.5 * DEG,
    negativeStallAlpha: -11 * DEG,
    /** Lift and drag scale of the fully separated (flat plate) wing. */
    flatPlateLift: 1.1,
    flatPlateDrag: 1.8,

    cd0: 0.027,
    gearCd: 0.018,
    spoilerCd: 0.07,
    /** Lift coefficient removed by fully deployed ground spoilers. */
    spoilerLiftDump: 0.65,

    flaps: [
      { label: '0', deflectionDeg: 0, cl0: 0.25, stallAlpha: 14 * DEG, cd0: 0, cm0: 0, maxSpeedKt: 999 },
      { label: '1', deflectionDeg: 15, cl0: 0.72, stallAlpha: 13 * DEG, cd0: 0.014, cm0: -0.02, maxSpeedKt: 185 },
      { label: '2', deflectionDeg: 30, cl0: 1.12, stallAlpha: 12 * DEG, cd0: 0.048, cm0: -0.04, maxSpeedKt: 155 },
    ] as FlapStage[],
    /** Seconds to travel one flap stage. */
    flapStageTime: 3,

    groundEffect: {
      /** Extra lift right at the runway, as a fraction of normal lift. */
      liftGain: 0.12,
      /** Ground effect fades out above this many wingspans. */
      maxHeightSpans: 1.0,
      /** Nose-down pitching moment near the ground (less downwash on the tail). */
      noseDownCm: 0.025,
    },
  },

  pitch: {
    /** Pitching moment at zero alpha, neutral elevator (sets the clean trim angle). */
    cm0: 0.07,
    /** Static stability: restoring moment per radian of alpha. More negative is stiffer. */
    cmAlpha: -2.0,
    /** Pitch damping. More negative settles faster. */
    cmq: -50,
    /** Pitching moment at full elevator. */
    cmElevator: 0.48,
    /** Nose-down moment added once the wing is stalled. */
    stallBreakCm: -0.18,
    /** Thrust line distance below the CG (positive gives nose-up with power). */
    thrustArm: 0.15,
    /** Elevator surface travel, full range per second. */
    elevatorRate: 4.5,
    /** How fast trim follows a held stick, per second. 0 turns auto-trim off. */
    autoTrimRate: 0.14,
    trimLimit: 0.6,
  },

  engine: {
    /** Combined static thrust of both engines, N. */
    maxStaticThrust: 62000,
    /** Propeller thrust falls this fraction per m/s of airspeed. */
    thrustLapsePerMs: 0.0038,
    minLapseFactor: 0.3,
    /** Thrust scales with (density ratio)^densityExponent. */
    densityExponent: 0.7,
    /** Gas generator speed at flight idle, fraction of max. */
    idleN: 0.62,
    idleThrustFraction: 0.05,
    /** Ground-idle beta reduces residual thrust on the runway so the plane stops at idle. */
    groundIdleThrustFraction: 0.015,
    thrustExponent: 1.4,
    /** Time constants for spooling up and down at high RPM, seconds. */
    spoolUpTime: 1.8,
    spoolDownTime: 1.2,
    /** Spool time is multiplied by up to this much near zero RPM. */
    lowRpmSpoolFactor: 2.5,
    /** Starter motor target speed and the speed at which fuel lights. */
    starterN: 0.26,
    lightoffN: 0.21,
    starterTime: 1.6,
    /** Windmilling speed per m/s of airspeed with the engine off, capped. */
    windmillPerMs: 0.0025,
    windmillMax: 0.3,
    windmillTime: 3,
    /** Drag coefficient of a dead engine's propeller until it is feathered. Also stands in for the yaw a side view cannot show. */
    windmillingCd: 0.02,
    /** An engine fire destroys the aircraft after this long, seconds. */
    fireLimitSeconds: 60,
    /** Engine failures wait until the aircraft is this high, metres. */
    failureMinHeight: 60,
    /**
     * Propeller reverse, used on the ground only. The lever goes past idle into
     * reverse, the blades swing through flat pitch and the engines spool up.
     */
    reverse: {
      /** Gas generator speed at full reverse, fraction of max. */
      maxN: 0.85,
      /** Reverse thrust at full reverse and sea level, fraction of max static thrust. */
      maxThrustFraction: 0.4,
      /** Seconds for the blades to swing between forward and reverse pitch. */
      transitionTime: 0.85,
    },
  },

  gear: {
    extendTime: 6,
    /** Alternate extension: the gear falls and locks under gravity, much slower than the hydraulics. */
    alternateExtendTime: 25,
    retractTime: 7,
    /** Maximum speed with the gear down (VLE), knots. */
    maxExtendedSpeedKt: 185,
    legs: [
      {
        id: 'main',
        x: -1.0,
        y: -2.45,
        gasForce: 1.15e5,
        gasLength: 0.42,
        polytropic: 1.35,
        tyreStiffness: 2.2e6,
        stiffness: 1.2e6,
        damping: 3.0e4,
        dampingQuadratic: 2.0e4,
        travel: 0.34,
        wheelRadius: 0.45,
        braked: true,
        collapseFpm: 840,
        retractRise: 1.0,
      },
      {
        id: 'nose',
        x: 10.6,
        y: -2.4,
        gasForce: 1.4e4,
        gasLength: 0.3,
        polytropic: 1.35,
        tyreStiffness: 6e5,
        stiffness: 2.2e5,
        damping: 6e3,
        dampingQuadratic: 4e3,
        travel: 0.25,
        wheelRadius: 0.33,
        braked: false,
        collapseFpm: 520,
        retractRise: 1.0,
      },
    ] as GearLegConfig[],
    /** Oleos damp extension (rebound) this many times harder than compression, which stops bouncing. */
    reboundDamping: 3,
    /** Bottoming out adds a spring this many times stiffer. */
    bottomStiffness: 15,
    rollingFriction: 0.015,
    grassRollingFriction: 0.08,
    /** Peak braking friction with anti-skid. */
    brakeFriction: 0.5,
    grassBrakeFriction: 0.3,
    /** Slip speed over which friction builds up (smooths out the stop). */
    frictionSlipSpeed: 0.4,
    /** Wheel spin-up rate per unit of load factor, 1/s. Higher spins up faster (less smoke). */
    wheelSpinUpRate: 12,
  },

  /** Points on the airframe that must never touch the ground. */
  body: {
    points: [
      { id: 'tail', x: -9.0, y: -0.95 },
      { id: 'belly', x: -2.0, y: -1.55 },
      { id: 'bellyFwd', x: 5.0, y: -1.35 },
      { id: 'nose', x: 12.8, y: -0.7 },
      { id: 'prop', x: 4.6, y: -0.65 },
    ] as BodyPointConfig[],
    tailStiffness: 3.0e6,
    tailDamping: 2.0e5,
    tailFriction: 0.5,
    /** Tail contact faster than this (m/s) is an impact, not a scrape. */
    tailImpactSpeed: 3,
  },

  spoilers: {
    deployRate: 2.5,
    /** Ground spoilers only deploy above this groundspeed. */
    minSpeedKt: 40,
    /** And only with the throttle below this. */
    maxThrottle: 0.08,
  },

  buffet: {
    /** Random vertical force at full buffet, fraction of weight. */
    forceFraction: 0.05,
    /** Random pitching torque at full buffet, N·m. */
    torque: 3.0e4,
  },

  limits: {
    /** Maximum operating speed, knots. */
    vmoKt: 250,
    /** Stall warning fires this many degrees before the stall. */
    stallWarningMargin: 2.0 * DEG,
  },

  controls: {
    /** Stick travel per second toward a held key, and back to centre on release. */
    stickRiseRate: 2.4,
    stickReturnRate: 5.5,
    /** Stick authority while Shift is held. */
    fineFactor: 0.35,
    /** Throttle lever travel per second while a key is held. */
    throttleRate: 0.55,
    /** Lever travel per second through the reverse range. */
    reverseRate: 1.8,
    brakeRate: 3,
  },

  wind: {
    /** Mean headwind range for a flight, knots (negative is a tailwind). */
    meanKt: [-4, 16] as [number, number],
    gustKt: [0, 10] as [number, number],
    /** Vertical turbulence strength, m/s. */
    turbulence: 0.7,
    /** Seconds between gust peaks. */
    gustPeriod: 6,
    /** Boundary layer: roughness length and the height where full wind is reached, metres. */
    roughness: 0.05,
    shearRefHeight: 100,
  },
};

export type PhysicsConfig = typeof physicsConfig;
