import { describe, expect, it } from 'vitest';
import { gradeLanding, sinkGrade, type LandingMetrics, type TouchdownData } from '../src/game/grading';
import { LandingMonitor } from '../src/game/landing';

function td(over: Partial<TouchdownData> = {}): TouchdownData {
  return {
    t: 0,
    runwayId: 'B',
    distance: 350,
    sinkFpm: 100,
    pitchDeg: 3.5,
    airspeedKt: 114,
    vrefKt: 115,
    firstLeg: 'main',
    ...over,
  };
}

function metrics(over: Partial<LandingMetrics> = {}): LandingMetrics {
  return { ...LandingMonitor.emptyMetrics(), touchdown: td(), peakG: 1.2, rolloutM: 900, ...over };
}

describe('landing grade', () => {
  it('maps sink rate to grade bands', () => {
    expect(sinkGrade(90)).toBe('BUTTER');
    expect(sinkGrade(250)).toBe('FIRM');
    expect(sinkGrade(600)).toBe('HARD');
    expect(sinkGrade(900)).toBe('FAIL');
  });

  it('gives a near-perfect landing full marks', () => {
    const r = gradeLanding(metrics());
    expect(r.grade).toBe('BUTTER');
    expect(r.score).toBeGreaterThanOrEqual(98);
  });

  it('marks nose-wheel-first landings at least HARD', () => {
    const r = gradeLanding(metrics({ touchdown: td({ firstLeg: 'nose', pitchDeg: -1 }) }));
    expect(r.grade).toBe('HARD');
    expect(r.notes.some((n) => n.includes('Nose wheel first'))).toBe(true);
  });

  it('downgrades a bounced landing', () => {
    const r = gradeLanding(metrics({ bounces: 1 }));
    expect(r.grade).toBe('FIRM');
    expect(r.score).toBeLessThan(95);
  });

  it('fails a tailstrike without destroying the aircraft', () => {
    const r = gradeLanding(metrics({ tailstrike: true }));
    expect(r.grade).toBe('FAIL');
    expect(r.title).toBe('TAILSTRIKE');
    expect(r.destroyed).toBe(false);
    expect(r.score).toBeLessThanOrEqual(25);
  });

  it('reports crashes by reason with zero score', () => {
    const r = gradeLanding(metrics({ failure: 'MAIN GEAR COLLAPSE', destroyed: true }));
    expect(r.title).toBe('MAIN GEAR COLLAPSE');
    expect(r.score).toBe(0);
  });

  it('penalises landing long and fast', () => {
    const good = gradeLanding(metrics()).score;
    const long = gradeLanding(metrics({ touchdown: td({ distance: 1100, airspeedKt: 135 }) }));
    expect(long.score).toBeLessThan(good - 25);
    expect(long.notes.some((n) => n.includes('Long landing'))).toBe(true);
  });
});
