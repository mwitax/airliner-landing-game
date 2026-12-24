import { describe, expect, it } from 'vitest';
import { gameConfig } from '../src/config/gameConfig';
import { DEG, FPM, KT } from '../src/core/math';
import { airPathAngle, approachLights, glideRateFpm, PAPI_HEIGHT } from '../src/sim/approach';
import { createTrimmedAircraft } from '../src/sim/trim';

describe('approach guidance', () => {
  const slope = gameConfig.world.glideSlopeDeg * DEG;
  it.each([
    { wx: 0, wy: 0 },
    { wx: -15 * KT, wy: 0.6 },
    { wx: 4 * KT, wy: -0.4 },
  ])('starts on the indicated descent rate with wind $wx, $wy', wind => {
    const airspeed = gameConfig.scenarios.approach.speedKt * KT;
    const aircraft = createTrimmedAircraft({
      x: 0, y: 420, airspeed, wind,
      gamma: airPathAngle(-slope, airspeed, wind), flapStage: 1, gearDown: false,
    });
    expect(Math.atan2(aircraft.vy, aircraft.vx)).toBeCloseTo(-slope, 8);
    expect(Math.hypot(aircraft.vx - wind.wx, aircraft.vy - wind.wy)).toBeCloseTo(airspeed, 8);
    expect(aircraft.vy / FPM).toBeCloseTo(glideRateFpm(aircraft.vx), 6);
    expect(aircraft.wind).toEqual(wind);
  });

  it.each([[2, 0], [2.7, 1], [3, 2], [3.3, 3], [4, 4]])(
    'reports %d degrees with %d white lamps, measured from the same point',
    (degrees, count) => {
      const distance = 480;
      const lights = approachLights(gameConfig.world.aimingPointM - distance, PAPI_HEIGHT + distance * Math.tan(degrees * DEG));
      expect(lights.white.filter(Boolean)).toHaveLength(count);
      expect(lights.deviationDeg).toBeCloseTo(degrees - gameConfig.world.glideSlopeDeg);
    },
  );
});
