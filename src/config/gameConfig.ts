/**
 * Game-level settings: title, world layout, scenarios, camera, grading and replay.
 * Flight physics lives in physicsConfig.ts.
 */

export interface RunwayDef {
  id: string;
  name: string;
  code: string;
  /** World x of the landing threshold, metres. Aircraft land toward +x. */
  threshold: number;
  length: number;
  width: number;
  designator: string;
}

export type TimeOfDay = 'day' | 'golden' | 'dusk';

export const gameConfig = {
  title: 'FLARE',
  subtitle: 'Regional landing prototype',

  world: {
    runways: [
      { id: 'A', name: 'Ashford', code: 'ASF', threshold: 0, length: 2200, width: 45, designator: '09' },
      { id: 'B', name: 'Brennan Bay', code: 'BRB', threshold: 18000, length: 2200, width: 45, designator: '09' },
    ] as RunwayDef[],
    /** Runway the flight is heading for. */
    destination: 'B',
    /** Glide slope and aiming point used by the PAPI, the HUD and the autopilot. */
    glideSlopeDeg: 3,
    aimingPointM: 300,
    /** PAPI transition angles from the unit nearest the runway outward, degrees. */
    papiAngles: [3.5, 3.17, 2.83, 2.5],
    timeOfDay: 'random' as TimeOfDay | 'random',
  },

  scenarios: {
    approach: {
      label: 'Final approach',
      detail: '4.3 nm out, 1,400 ft, flaps 1, gear up',
      /** Distance from the aiming point at the start, metres. */
      distanceM: 8000,
      speedKt: 145,
      flapStage: 1,
      gearDown: false,
    },
    flight: {
      label: 'Full flight',
      detail: 'Cold start at Ashford, land at Brennan Bay',
      /** Distance past runway A's threshold where the aircraft is parked. */
      startOffsetM: 120,
      flapStage: 1,
    },
  },

  camera: {
    /** Visible world width near the ground and high up, metres. */
    groundViewM: 150,
    highViewM: 850,
    /** Height above ground at which the camera is fully zoomed out. */
    highAltitudeM: 900,
    zoomTau: 0.8,
    /** Distance from the camera to the aircraft's plane, used for perspective. */
    viewerDistance: 90,
    /** Seconds of velocity the camera looks ahead. */
    lookAhead: 1.2,
    minUserZoom: 0.4,
    maxUserZoom: 3,
  },

  grading: {
    /** Sink rate bands at touchdown, ft/min. Anything past `hardFpm` breaks the gear. */
    butterFpm: 180,
    firmFpm: 400,
    hardFpm: 720,
    /** Ideal touchdown pitch range, degrees. */
    idealPitchDeg: [1.5, 6.5] as [number, number],
    /** Ideal and acceptable touchdown distance past the threshold, metres. */
    idealZoneM: [200, 500] as [number, number],
    zoneM: [150, 900] as [number, number],
    /** Touchdown speed window around Vref, knots. */
    speedToleranceKt: 8,
    speedLimitKt: 20,
    /** A bounce counts once the mains are off the ground this long, seconds. */
    bounceTime: 0.3,
    /** Climbing this high after touchdown counts as a touch-and-go, metres. */
    touchAndGoHeight: 30,
    /** The landing is complete below this groundspeed, m/s. */
    stoppedSpeed: 1.5,
  },

  replay: {
    preTouchdownSeconds: 15,
    /** Every step is kept this long after touchdown; after that frames are thinned to save memory. */
    fullRateSeconds: 30,
    thinnedHz: 10,
    /**
     * Frame budget for the thinned part of the rollout. Idle thrust alone holds a
     * 10 kt creep, so a rollout can last many minutes. When the budget fills, every
     * other thinned frame is dropped and the rate halves, so memory stays bounded
     * (about 30 MB) however long it lasts, and the stop is always recorded.
     */
    maxThinnedFrames: 6000,
    ghostSampleHz: 10,
    storageKey: 'flare.bestLanding.v1',
  },
};

export type GameConfig = typeof gameConfig;

export function runwayById(id: string): RunwayDef {
  const rwy = gameConfig.world.runways.find((r) => r.id === id);
  if (!rwy) throw new Error(`Unknown runway ${id}`);
  return rwy;
}

export function destinationRunway(): RunwayDef {
  return runwayById(gameConfig.world.destination);
}

/** The runway whose surface (or approach area) contains x, if any. */
export function runwayNear(x: number, approachMargin = 1000): RunwayDef | null {
  for (const r of gameConfig.world.runways) {
    if (x >= r.threshold - approachMargin && x <= r.threshold + r.length + 300) return r;
  }
  return null;
}

export function isOnRunwaySurface(x: number): boolean {
  return gameConfig.world.runways.some((r) => x >= r.threshold && x <= r.threshold + r.length);
}
