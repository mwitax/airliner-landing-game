import { physicsConfig } from '../config/physicsConfig';
import { clamp, DEG } from '../core/math';
import { flapParams } from '../sim/aero';
import type { AircraftView } from '../sim/view';
import type { Camera } from './camera';

type Ctx = CanvasRenderingContext2D;

const LEGS = physicsConfig.gear.legs;
const LIVERY = {
  body: '#f4f6f9',
  bodyShade: '#c9d0da',
  belly: '#aeb6c2',
  accent: '#ff6a3d',
  navy: '#1c2f4e',
  window: '#22324a',
  metal: '#8d96a3',
  tyre: '#16181c',
  hub: '#b9c0ca',
};

export interface AircraftPose {
  x: number;
  y: number;
  pitch: number;
  flapsPos: number;
  gearPos: number;
  elevator: number;
  spoilers: number;
  legComp: number[];
  wheelAngle: number[];
  n: number;
  engineRunning: boolean;
}

export function poseFromView(v: AircraftView): AircraftPose {
  return {
    x: v.x,
    y: v.y,
    pitch: v.pitch,
    flapsPos: v.flapsPos,
    gearPos: v.gearPos,
    elevator: v.elevator,
    spoilers: v.spoilers,
    legComp: v.legComp,
    wheelAngle: v.wheelAngle,
    // The near side of the aircraft shows engine 2.
    n: v.engines[1].n,
    engineRunning: v.engines.some((e) => e.mode === 'running'),
  };
}

interface DrawOptions {
  /** Accumulated propeller angle, radians. */
  propAngle: number;
  time: number;
  /** 0..1: how much navigation and landing lights show. */
  lights: number;
  ghost?: boolean;
  crashed?: boolean;
}

function fuselagePath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(13.7, -0.25);
  ctx.quadraticCurveTo(13.88, 0.35, 12.42, 0.62);
  ctx.quadraticCurveTo(11.6, 1.36, 10.4, 1.35);
  ctx.lineTo(-7.8, 1.35);
  ctx.quadraticCurveTo(-11.5, 1.32, -13.7, 1.0);
  ctx.lineTo(-14.1, 0.72);
  ctx.lineTo(-13.6, 0.38);
  ctx.quadraticCurveTo(-9.6, -1.05, -5.6, -1.35);
  ctx.lineTo(9.8, -1.35);
  ctx.quadraticCurveTo(13.1, -1.25, 13.7, -0.25);
  ctx.closePath();
}

function finPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(-7.6, 1.3);
  ctx.quadraticCurveTo(-10.2, 2.4, -11.9, 6.3);
  ctx.lineTo(-13.95, 6.35);
  ctx.lineTo(-14.05, 0.95);
  ctx.closePath();
}

function wheel(ctx: Ctx, cx: number, cy: number, r: number, angle: number): void {
  ctx.fillStyle = LIVERY.tyre;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = LIVERY.hub;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5b636e';
  ctx.lineWidth = r * 0.1;
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = -angle + (k * Math.PI * 2) / 3;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45);
  }
  ctx.stroke();
}

/** One gear leg: oleo strut that compresses, retracting forward into its bay. */
function gearLeg(ctx: Ctx, pivotX: number, pivotY: number, legIndex: number, pose: AircraftPose): void {
  const lc = LEGS[legIndex];
  const deployed = clamp(pose.gearPos, 0, 1);
  if (deployed < 0.04) return;
  const comp = pose.legComp[legIndex] ?? 0;
  const wheelCy = lc.y + lc.wheelRadius + comp;
  const length = pivotY - wheelCy;
  const swing = (1 - deployed) * 95 * DEG;
  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate(swing);
  const cylLen = length * 0.55;
  ctx.fillStyle = LIVERY.metal;
  ctx.fillRect(-0.13, -cylLen, 0.26, cylLen);
  ctx.fillStyle = '#d8dde4';
  ctx.fillRect(-0.08, -length, 0.16, length - cylLen + 0.05);
  // Torque link.
  ctx.strokeStyle = '#6f7782';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(0.13, -cylLen + 0.1);
  ctx.lineTo(0.35, -cylLen - (length - cylLen) * 0.45);
  ctx.lineTo(0.08, -length + 0.15);
  ctx.stroke();
  wheel(ctx, 0, -length, lc.wheelRadius, pose.wheelAngle[legIndex] ?? 0);
  ctx.restore();
}

/** Draw the regional airliner in body coordinates (metres, y up). */
export function drawAircraft(ctx: Ctx, cam: Camera, pose: AircraftPose, opt: DrawOptions): void {
  const p = cam.project(pose.x, pose.y, 0);
  const ppm = cam.ppm;
  if (p.sx < -40 * ppm || p.sx > cam.width + 40 * ppm) return;

  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.rotate(-pose.pitch);
  ctx.scale(ppm, -ppm);
  ctx.lineJoin = 'round';

  if (opt.ghost) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#7fe8ff';
    fuselagePath(ctx);
    ctx.fill();
    finPath(ctx);
    ctx.fill();
    ctx.fillRect(-0.7, 1.4, 2.4, 0.45);
    ctx.fillRect(-14.2, 6.3, 3.2, 0.3);
    ctx.restore();
    return;
  }

  const crashed = !!opt.crashed;

  // Far-side horizontal stabiliser peeks out behind the fin.
  ctx.fillStyle = LIVERY.bodyShade;
  ctx.fillRect(-14.2, 6.25, 3.0, 0.22);

  // Main gear (behind the sponson) and nose gear.
  if (!crashed) {
    gearLeg(ctx, -1.0, -1.05, 0, pose);
    gearLeg(ctx, 10.6, -0.95, 1, pose);
  }

  // Vertical fin with the livery.
  finPath(ctx);
  const fin = ctx.createLinearGradient(-14, 2, -10, 4);
  fin.addColorStop(0, '#0b172c');
  fin.addColorStop(0.68, '#234267');
  fin.addColorStop(1, '#6983a1');
  ctx.fillStyle = fin;
  ctx.fill();
  ctx.save();
  finPath(ctx);
  ctx.clip();
  ctx.fillStyle = LIVERY.accent;
  ctx.beginPath();
  ctx.moveTo(-9, 1.2);
  ctx.quadraticCurveTo(-11.5, 3.2, -14.2, 3.4);
  ctx.lineTo(-14.2, 4.3);
  ctx.quadraticCurveTo(-11.2, 3.9, -8.4, 1.2);
  ctx.fill();
  ctx.fillStyle = '#ffb056';
  ctx.beginPath();
  ctx.moveTo(-14.1, 3.38);
  ctx.lineTo(-14.1, 3.06);
  ctx.quadraticCurveTo(-11.2, 3, -9, 1.2);
  ctx.quadraticCurveTo(-11.5, 3.2, -14.1, 3.38);
  ctx.fill();
  ctx.transform(1, 0, 0.22, 1, -1.04, 0);
  ctx.fillStyle = '#fffaf1';
  for (let i = 0; i < 3; i++) ctx.fillRect(-13.48 + i * 0.43, 4.45, 0.27, 1.28);
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(-13.2, 6.3);
  ctx.lineTo(-13.25, 1.25);
  ctx.stroke();

  // T-tail: stabiliser plus an elevator that deflects with the pitch input.
  ctx.fillStyle = LIVERY.body;
  ctx.beginPath();
  ctx.moveTo(-10.9, 6.42);
  ctx.quadraticCurveTo(-11.6, 6.72, -13.25, 6.62);
  ctx.lineTo(-13.25, 6.3);
  ctx.quadraticCurveTo(-11.6, 6.25, -10.9, 6.42);
  ctx.fill();
  ctx.save();
  ctx.translate(-13.25, 6.46);
  ctx.rotate(-clamp(pose.elevator, -1, 1) * 20 * DEG);
  ctx.fillStyle = LIVERY.bodyShade;
  ctx.beginPath();
  ctx.moveTo(0, 0.16);
  ctx.lineTo(-1.15, 0.02);
  ctx.lineTo(0, -0.16);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Fuselage.
  fuselagePath(ctx);
  const body = ctx.createLinearGradient(0, 1.4, 0, -1.4);
  const twilight = opt.lights > 0.8;
  const warm = opt.lights > 0.3;
  body.addColorStop(0, warm ? '#ffe0b4' : '#e9f2ff');
  body.addColorStop(0.1, twilight ? '#d5b5bd' : '#ffffff');
  body.addColorStop(0.34, twilight ? '#a09bb1' : '#e1e8f1');
  body.addColorStop(0.5, twilight ? '#75748b' : '#c8d1de');
  body.addColorStop(0.77, twilight ? '#424159' : '#8491a4');
  body.addColorStop(0.94, twilight ? '#282939' : '#566076');
  body.addColorStop(1, warm ? '#c69880' : '#889aab');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.save();
  fuselagePath(ctx);
  ctx.clip();
  // Panel joints, wing shadow and a high reflection along the cabin roof.
  ctx.fillStyle = 'rgba(26,43,62,0.11)';
  for (let x = -12; x <= 13; x += 1.6) ctx.fillRect(x, -1.5, 0.025, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(-13, 1.04, 24, 0.07);
  const shade = ctx.createLinearGradient(0, 1.25, 0, -0.6);
  shade.addColorStop(0, 'rgba(13,25,50,0.55)');
  shade.addColorStop(1, 'rgba(13,25,50,0)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(-2.4, 1.4);
  ctx.lineTo(4, 1.4);
  ctx.lineTo(1.2, -0.6);
  ctx.lineTo(-4.8, -0.6);
  ctx.fill();
  ctx.fillStyle = LIVERY.navy;
  ctx.fillRect(-15, -0.42, 30, 0.2);
  ctx.fillStyle = LIVERY.accent;
  ctx.fillRect(-15, -0.62, 30, 0.12);
  ctx.restore();
  fuselagePath(ctx);
  ctx.strokeStyle = 'rgba(20,30,45,0.35)';
  ctx.lineWidth = 0.05;
  ctx.stroke();

  // Windows, doors, cockpit glazing.
  const glass = ctx.createLinearGradient(0, 0.65, 0, 0.12);
  glass.addColorStop(0, '#5882a5');
  glass.addColorStop(0.42, LIVERY.window);
  glass.addColorStop(1, twilight ? '#ffd896' : '#0e1625');
  ctx.lineWidth = 0.045;
  ctx.strokeStyle = 'rgba(249,252,255,0.64)';
  ctx.fillStyle = glass;
  for (let x = -5.9; x < 8.6; x += 0.82) {
    ctx.beginPath();
    ctx.roundRect(x, 0.11, 0.35, 0.48, 0.14);
    ctx.stroke();
    ctx.fill();
  }
  for (const x of [-7.38, 9.05]) {
    ctx.strokeStyle = 'rgba(30,40,55,0.55)';
    ctx.beginPath();
    ctx.roundRect(x, -1.03, 0.84, 1.86, 0.14);
    ctx.stroke();
    ctx.fillStyle = glass;
    ctx.fillRect(x + 0.28, 0.2, 0.28, 0.31);
    ctx.fillRect(x + 0.12, -0.06, 0.22, 0.06);
    ctx.fillStyle = LIVERY.accent;
    ctx.fillRect(x + 0.28, 0.87, 0.28, 0.07);
  }
  const windshield = ctx.createLinearGradient(0, 1.18, 0, 0.42);
  windshield.addColorStop(0, '#88adc4');
  windshield.addColorStop(0.58, '#203653');
  windshield.addColorStop(1, '#0c1729');
  ctx.fillStyle = windshield;
  ctx.beginPath();
  ctx.moveTo(10.65, 0.51);
  ctx.lineTo(12.48, 0.51);
  ctx.lineTo(11.72, 0.99);
  ctx.lineTo(10.69, 1.11);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = LIVERY.body;
  ctx.lineWidth = 0.065;
  ctx.beginPath();
  ctx.moveTo(11.49, 1.09);
  ctx.lineTo(11.6, 0.5);
  ctx.stroke();
  ctx.fillStyle = LIVERY.navy;
  ctx.save();
  ctx.translate(-9.98, 0.22);
  ctx.scale(0.01, -0.01);
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('FL-072', 0, 0);
  ctx.restore();
  ctx.fillStyle = LIVERY.metal;
  for (const x of [-5.1, 6.2]) {
    ctx.beginPath();
    ctx.moveTo(x - 0.18, 1.33);
    ctx.lineTo(x - 0.31, 1.73);
    ctx.lineTo(x + 0.08, 1.33);
    ctx.fill();
  }

  // Main gear sponson.
  const fairing = ctx.createLinearGradient(0, -0.85, 0, -1.6);
  fairing.addColorStop(0, LIVERY.belly);
  fairing.addColorStop(1, '#363e51');
  ctx.fillStyle = fairing;
  ctx.beginPath();
  ctx.moveTo(-3.4, -0.85);
  ctx.quadraticCurveTo(-3.2, -1.6, -2.0, -1.6);
  ctx.lineTo(0.4, -1.6);
  ctx.quadraticCurveTo(1.5, -1.5, 1.6, -0.85);
  ctx.closePath();
  ctx.fill();

  // Wing root fairing and high wing seen end-on.
  ctx.fillStyle = LIVERY.body;
  ctx.beginPath();
  ctx.moveTo(-2.6, 1.3);
  ctx.quadraticCurveTo(0.4, 1.75, 3.2, 1.3);
  ctx.fill();

  const flap = flapParams(pose.flapsPos);
  const flapFrac = pose.flapsPos / (physicsConfig.aero.flaps.length - 1);
  ctx.save();
  ctx.translate(-0.45 - 0.35 * flapFrac, 1.62 - 0.08 * flapFrac);
  ctx.rotate(flap.deflectionDeg * DEG);
  ctx.fillStyle = LIVERY.bodyShade;
  ctx.beginPath();
  ctx.moveTo(0.1, 0.14);
  ctx.lineTo(-0.95, 0.0);
  ctx.lineTo(0.1, -0.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#e9edf2';
  ctx.beginPath();
  ctx.moveTo(1.7, 1.6);
  ctx.quadraticCurveTo(1.6, 1.98, 0.6, 2.0);
  ctx.quadraticCurveTo(-0.3, 1.95, -0.55, 1.74);
  ctx.lineTo(-0.5, 1.56);
  ctx.quadraticCurveTo(0.6, 1.45, 1.7, 1.6);
  ctx.fill();
  if (pose.spoilers > 0.02) {
    ctx.save();
    ctx.translate(0.35, 1.97);
    ctx.rotate(-pose.spoilers * 55 * DEG);
    ctx.fillStyle = LIVERY.bodyShade;
    ctx.fillRect(-0.75, -0.04, 0.75, 0.08);
    ctx.restore();
  }

  // Engine nacelle (near side).
  const nacelle = ctx.createLinearGradient(0, 1.92, 0, 0.5);
  nacelle.addColorStop(0, warm ? '#ffdfa4' : '#d8e3ef');
  nacelle.addColorStop(0.16, LIVERY.body);
  nacelle.addColorStop(0.45, '#b7c5d5');
  nacelle.addColorStop(0.8, '#53647f');
  nacelle.addColorStop(1, '#202537');
  ctx.fillStyle = nacelle;
  ctx.beginPath();
  ctx.moveTo(4.25, 1.75);
  ctx.quadraticCurveTo(3.4, 1.95, 1.5, 1.85);
  ctx.lineTo(-2.4, 1.5);
  ctx.quadraticCurveTo(-1.6, 1.0, -0.2, 0.72);
  ctx.quadraticCurveTo(2.2, 0.5, 3.8, 0.62);
  ctx.quadraticCurveTo(4.35, 0.85, 4.25, 1.75);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,45,0.3)';
  ctx.lineWidth = 0.04;
  ctx.stroke();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(27,39,58,0.38)';
  for (const x of [-0.92, 0.2, 2.2, 3.68]) ctx.fillRect(x, 0.4, 0.04, 1.6);
  ctx.fillStyle = LIVERY.navy;
  ctx.fillRect(-2.4, 1.17, 6.6, 0.14);
  ctx.fillStyle = LIVERY.accent;
  ctx.fillRect(-2.4, 1.08, 6.6, 0.075);
  ctx.restore();
  ctx.fillStyle = '#2a2f37';
  ctx.beginPath();
  ctx.ellipse(3.95, 0.74, 0.32, 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-1.25, 0.81, 0.77, 0.2);
  ctx.fillStyle = LIVERY.accent;
  ctx.beginPath();
  ctx.moveTo(4.3, 0.85);
  ctx.quadraticCurveTo(5.25, 1.22, 4.3, 1.62);
  ctx.closePath();
  ctx.fill();

  // Propeller: individual blades at low RPM, a blurred disc when spinning.
  const hubX = 4.55;
  const hubY = 1.24;
  const R = 1.95;
  const rpm = pose.n;
  const blur = clamp((rpm - 0.12) / 0.25, 0, 1);
  if (blur < 1) {
    ctx.globalAlpha = 1 - blur * 0.8;
    ctx.fillStyle = '#20242b';
    for (let k = 0; k < 6; k++) {
      const a = opt.propAngle + (k * Math.PI) / 3;
      const tip = Math.cos(a) * R;
      const chord = 0.08 + 0.18 * Math.abs(Math.sin(a));
      ctx.fillRect(hubX - chord / 2, hubY, chord, tip);
    }
    ctx.globalAlpha = 1;
  }
  if (blur > 0) {
    const disc = ctx.createLinearGradient(0, hubY - R, 0, hubY + R);
    disc.addColorStop(0, 'rgba(40,45,55,0)');
    disc.addColorStop(0.15, `rgba(40,45,55,${0.22 * blur})`);
    disc.addColorStop(0.5, `rgba(40,45,55,${0.32 * blur})`);
    disc.addColorStop(0.85, `rgba(40,45,55,${0.22 * blur})`);
    disc.addColorStop(1, 'rgba(40,45,55,0)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.ellipse(hubX, hubY, 0.2, R, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${0.25 * blur})`;
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.ellipse(hubX, hubY, 0.16, R * 0.98, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (crashed) {
    fuselagePath(ctx);
    ctx.fillStyle = 'rgba(25,20,18,0.55)';
    ctx.fill();
  }

  // Lights: red beacon, white tail strobe, landing light when the gear is down.
  if (!crashed) {
    const beaconOn = Math.sin(opt.time * Math.PI * 2 * 1.1) > 0.6;
    const strobeOn = opt.time % 1.3 < 0.06 || (opt.time % 1.3 > 0.16 && opt.time % 1.3 < 0.22);
    ctx.globalCompositeOperation = 'lighter';
    if (beaconOn && pose.engineRunning) lamp(ctx, 0.3, 1.82, 0.8, 'rgba(255,40,30,0.9)');
    if (beaconOn && pose.engineRunning) lamp(ctx, -2.0, -1.62, 0.7, 'rgba(255,40,30,0.9)');
    if (strobeOn && pose.engineRunning) lamp(ctx, -13.95, 6.6, 1.6, 'rgba(255,255,255,0.95)');
    if (pose.engineRunning) lamp(ctx, -14.1, 0.72, 0.5, 'rgba(255,255,255,0.7)');
    if (pose.gearPos > 0.98 && pose.engineRunning) {
      // Feather the edges of the beam and let it dissipate in daylight.
      ctx.save();
      ctx.translate(10.8, -1);
      ctx.rotate(-0.058);
      ctx.scale(1, 0.09);
      const beam = ctx.createRadialGradient(0, 0, 0, 35, 0, 32);
      beam.addColorStop(0, 'rgba(255,242,198,0.72)');
      beam.addColorStop(0.45, 'rgba(255,242,198,0.18)');
      beam.addColorStop(1, 'rgba(255,242,198,0)');
      ctx.fillStyle = beam;
      ctx.globalAlpha = opt.lights * 0.72;
      ctx.fillRect(0, -32, 67, 64);
      ctx.restore();
      ctx.globalAlpha = 1;
      lamp(ctx, 10.8, -1.0, 0.55, 'rgba(255,250,230,0.95)');
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.restore();
}

function lamp(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Soft shadow on the ground under the aircraft. */
export function drawShadow(ctx: Ctx, cam: Camera, pose: AircraftPose, strength: number, sunSlope: number): void {
  const h = Math.max(0, pose.y - 1.4);
  const alpha = strength * clamp(1 - h / 220, 0, 1);
  if (alpha <= 0.01) return;
  const x = pose.x - h * sunSlope;
  const c = cam.project(x, 0, 3);
  const halfLen = 14 * Math.abs(Math.cos(pose.pitch)) * cam.ppm * c.s * (1 + h / 400);
  const depth = Math.max(2, (cam.project(x, 0, 9).sy - cam.project(x, 0, -3).sy) * 0.5);
  const g = ctx.createRadialGradient(c.sx, c.sy, 0, c.sx, c.sy, halfLen);
  g.addColorStop(0, `rgba(10,15,20,${alpha})`);
  g.addColorStop(0.7, `rgba(10,15,20,${alpha * 0.6})`);
  g.addColorStop(1, 'rgba(10,15,20,0)');
  ctx.save();
  ctx.translate(c.sx, c.sy);
  ctx.scale(1, depth / halfLen);
  ctx.translate(-c.sx, -c.sy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, halfLen, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
