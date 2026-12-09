import { gameConfig } from '../config/gameConfig';
import { clamp, FT, formatThousands, invLerp } from '../core/math';

export type Grade = 'BUTTER' | 'FIRM' | 'HARD' | 'FAIL';
export type Rating = 'good' | 'ok' | 'bad';

export interface TouchdownData {
  t: number;
  runwayId: string | null;
  /** Main gear touchdown distance past the threshold, metres (negative = short). */
  distance: number;
  sinkFpm: number;
  pitchDeg: number;
  airspeedKt: number;
  vrefKt: number;
  firstLeg: 'main' | 'nose';
}

export interface LandingMetrics {
  touchdown: TouchdownData | null;
  bounces: number;
  peakG: number;
  /** Sink rate of the nose wheel when it first touched, ft/min. */
  noseSinkFpm: number | null;
  tailstrike: boolean;
  bottomed: boolean;
  rolloutM: number | null;
  /** Set when the landing failed outright. */
  failure: string | null;
  /** The aircraft was destroyed (crash rather than a failed landing). */
  destroyed: boolean;
}

export interface ResultRow {
  label: string;
  value: string;
  rating: Rating;
  /** Points scored for this row out of `max`. */
  points: number;
  max: number;
}

export interface LandingResult {
  grade: Grade;
  /** Big headline: the grade, or the crash reason. */
  title: string;
  score: number;
  destroyed: boolean;
  rows: ResultRow[];
  notes: string[];
  touchdown: TouchdownData | null;
}

const g = gameConfig.grading;

function band(value: number, ideal: [number, number], limit: [number, number]): number {
  if (value >= ideal[0] && value <= ideal[1]) return 1;
  if (value < ideal[0]) return clamp(invLerp(limit[0], ideal[0], value), 0, 1);
  return clamp(invLerp(limit[1], ideal[1], value), 0, 1);
}

const rate = (f: number): Rating => (f >= 0.85 ? 'good' : f >= 0.4 ? 'ok' : 'bad');

export function sinkGrade(sinkFpm: number): Grade {
  if (sinkFpm <= g.butterFpm) return 'BUTTER';
  if (sinkFpm <= g.firmFpm) return 'FIRM';
  if (sinkFpm <= g.hardFpm) return 'HARD';
  return 'FAIL';
}

const ORDER: Grade[] = ['BUTTER', 'FIRM', 'HARD', 'FAIL'];
const atLeast = (grade: Grade, floor: Grade): Grade => (ORDER.indexOf(grade) >= ORDER.indexOf(floor) ? grade : floor);

/** Score a landing out of 100 and pick its grade. */
export function gradeLanding(m: LandingMetrics): LandingResult {
  const td = m.touchdown;
  const notes: string[] = [];
  const rows: ResultRow[] = [];

  if (!td) {
    return {
      grade: 'FAIL',
      title: m.failure ?? 'NO LANDING',
      score: 0,
      destroyed: m.destroyed,
      rows,
      notes,
      touchdown: null,
    };
  }

  // Sink rate: 40 points, full marks up to 120 fpm, none at the hard limit.
  const sinkF = clamp(invLerp(g.hardFpm, 120, td.sinkFpm), 0, 1);
  rows.push({ label: 'Sink rate', value: `${Math.round(td.sinkFpm)} fpm`, rating: rate(sinkF), points: 40 * sinkF, max: 40 });

  // Pitch: 15 points, mains first with the nose up but clear of the tail.
  const pitchF = td.firstLeg === 'nose' ? 0 : band(td.pitchDeg, g.idealPitchDeg, [-0.5, 9]);
  rows.push({
    label: 'Touchdown pitch',
    value: `${td.pitchDeg >= 0 ? '+' : ''}${td.pitchDeg.toFixed(1)}°${td.firstLeg === 'nose' ? ' · nose first' : ''}`,
    rating: rate(pitchF),
    points: 15 * pitchF,
    max: 15,
  });

  // Touchdown zone: 20 points.
  const zoneF = band(td.distance, g.idealZoneM, g.zoneM);
  rows.push({
    label: 'Touchdown point',
    value: `${formatThousands(td.distance / FT)} ft past threshold`,
    rating: rate(zoneF),
    points: 20 * zoneF,
    max: 20,
  });

  // Speed: 10 points around Vref.
  const dv = td.airspeedKt - td.vrefKt;
  const speedF = band(dv, [-g.speedToleranceKt, g.speedToleranceKt], [-g.speedLimitKt, g.speedLimitKt]);
  rows.push({
    label: 'Speed vs Vref',
    value: `${Math.round(td.airspeedKt)} kt (${dv >= 0 ? '+' : ''}${Math.round(dv)})`,
    rating: rate(speedF),
    points: 10 * speedF,
    max: 10,
  });

  // Smoothness: 15 points; bounces, nose slam and g-load cost points.
  let smooth = 1;
  smooth -= 0.45 * m.bounces;
  if (m.noseSinkFpm !== null) smooth -= clamp(invLerp(250, 600, m.noseSinkFpm), 0, 1) * 0.4;
  smooth -= clamp(invLerp(1.45, 2.3, m.peakG), 0, 1) * 0.4;
  smooth = clamp(smooth, 0, 1);
  const bounceText = m.bounces === 0 ? 'no bounce' : `${m.bounces} bounce${m.bounces > 1 ? 's' : ''}`;
  rows.push({
    label: 'Smoothness',
    value: `${m.peakG.toFixed(2)} g · ${bounceText}`,
    rating: rate(smooth),
    points: 15 * smooth,
    max: 15,
  });

  if (m.rolloutM !== null) {
    rows.push({ label: 'Rollout', value: `${formatThousands(m.rolloutM / FT)} ft`, rating: 'good', points: 0, max: 0 });
  }

  let grade = sinkGrade(td.sinkFpm);
  if (grade === 'FAIL') grade = 'HARD';
  if (m.bounces > 0) {
    grade = atLeast(grade, 'FIRM');
    notes.push('Bounced: hold the flare attitude and let it settle.');
  }
  if (td.firstLeg === 'nose') {
    grade = atLeast(grade, 'HARD');
    notes.push('Nose wheel first: raise the nose a few degrees before touchdown.');
  }
  if (m.bottomed) notes.push('The struts bottomed out.');
  if (td.distance > g.zoneM[1]) notes.push('Long landing: you floated past the touchdown zone.');
  if (dv > g.speedToleranceKt) notes.push('Fast: bleed off speed earlier so the aircraft does not float.');

  let score = rows.reduce((sum, r) => sum + r.points, 0);
  let title: string = grade;
  let failure = m.failure;
  if (m.tailstrike && !failure) {
    failure = 'TAILSTRIKE';
    notes.push('Tailstrike: the pitch was above about 9.5° with the mains on the ground.');
  }
  if (failure !== null || m.destroyed) {
    grade = 'FAIL';
    title = failure ?? 'CRASH';
    score = Math.min(score, m.destroyed ? 0 : 25);
  }

  return { grade, title, score: Math.round(score), destroyed: m.destroyed, rows, notes, touchdown: td };
}
