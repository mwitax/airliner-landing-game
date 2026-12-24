import type { Camera } from './camera';

type Kind = 'mist' | 'smoke' | 'dust' | 'spark' | 'fire' | 'blackSmoke' | 'debris';

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  spin: number;
}

const MAX = 1400;

/** World-space particles: tyre smoke, dust, sparks, fire and debris. */
export class Particles {
  private list: Particle[] = [];

  clear(): void {
    this.list = [];
  }

  emit(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, life: number, size: number, grow: number): void {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ kind, x, y, z, vx, vy, life, maxLife: life, size, grow, spin: Math.random() * 6 });
  }

  /** Burst of tyre smoke where a wheel is skidding. */
  tyreSmoke(x: number, intensity: number, vx: number): void {
    const n = Math.min(6, Math.ceil(intensity * 6));
    for (let i = 0; i < n; i++) {
      this.emit(
        'smoke',
        x + (Math.random() - 0.5) * 1.2,
        0.4 + Math.random() * 0.4,
        (Math.random() - 0.5) * 3,
        vx * 0.35 + (Math.random() - 0.5) * 3,
        0.6 + Math.random() * 1.2,
        1.6 + Math.random() * 1.4,
        0.6 + intensity * 0.6,
        1.8 + Math.random(),
      );
    }
  }

  dust(x: number, vx: number): void {
    this.emit('dust', x, 0.3, (Math.random() - 0.5) * 4, vx * 0.3, 0.5 + Math.random(), 1.2 + Math.random(), 0.6, 1.4);
  }

  /** Misty spray kicked forward/outward by reverse propeller blast. */
  reverseSpray(x: number, y: number, vx: number, intensity: number): void {
    const n = Math.ceil(intensity * 2);
    for (let i = 0; i < n; i++) {
      this.emit(
        'mist',
        x + (Math.random() - 0.3) * 2.5,
        Math.max(0.25, y - Math.random() * 0.4),
        (Math.random() - 0.5) * 4,
        vx + 8 + Math.random() * 10,
        0.4 + Math.random() * 1.1,
        0.45 + Math.random() * 0.4,
        0.5 + intensity * 0.45,
        2.6,
      );
    }
  }

  sparks(x: number, vx: number): void {
    for (let i = 0; i < 4; i++) {
      this.emit('spark', x, 0.1, (Math.random() - 0.5) * 2, vx * (0.4 + Math.random() * 0.4), 1 + Math.random() * 3, 0.25 + Math.random() * 0.3, 0.12, 0);
    }
  }

  explosion(x: number, y: number, vx: number): void {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI;
      const sp = 4 + Math.random() * 14;
      this.emit('fire', x + (Math.random() - 0.5) * 12, y + Math.random() * 2, (Math.random() - 0.5) * 6, vx * 0.4 + Math.cos(a) * sp, Math.sin(a) * sp, 0.6 + Math.random() * 0.9, 1.5 + Math.random() * 2, 3);
    }
    for (let i = 0; i < 24; i++) {
      this.emit('debris', x + (Math.random() - 0.5) * 16, y + 1, (Math.random() - 0.5) * 4, vx * 0.5 + (Math.random() - 0.5) * 20, 6 + Math.random() * 12, 1.5 + Math.random() * 1.5, 0.3 + Math.random() * 0.5, 0);
    }
  }

  /** Flame and smoke streaming back from a burning engine. */
  engineFire(x: number, y: number, vx: number): void {
    this.emit('fire', x, y, 0, vx * 0.9, (Math.random() - 0.5) * 2, 0.2 + Math.random() * 0.2, 0.4, 1.5);
    this.emit('blackSmoke', x - 2, y, 0, vx * 0.7, Math.random(), 0.8 + Math.random() * 0.8, 0.5, 1.8);
  }

  /** Burning wreck: fire and a column of black smoke. */
  burn(x: number, y: number): void {
    this.emit('fire', x + (Math.random() - 0.5) * 14, y + Math.random() * 1.5, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, 0.6 + Math.random() * 0.5, 1.2 + Math.random(), 1.5);
    if (Math.random() < 0.5) {
      this.emit('blackSmoke', x + (Math.random() - 0.5) * 10, y + 3, -3 + Math.random() * 4, (Math.random() - 0.5) * 2, 3 + Math.random() * 2, 4 + Math.random() * 3, 2 + Math.random() * 2, 3.5);
    }
  }

  update(dt: number, windX: number): void {
    for (const p of this.list) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
      if (p.kind === 'mist' || p.kind === 'smoke' || p.kind === 'dust' || p.kind === 'blackSmoke') {
        p.vx += (windX - p.vx) * Math.min(1, dt * 0.8);
        p.vy *= 1 - dt * 0.6;
      } else if (p.kind === 'debris' || p.kind === 'spark') {
        p.vy -= 9.81 * dt;
        if (p.y < 0) {
          p.y = 0;
          p.vy *= -0.3;
          p.vx *= 0.6;
        }
      } else if (p.kind === 'fire') {
        p.vy += 2 * dt;
        p.vx *= 1 - dt * 1.5;
      }
    }
    this.list = this.list.filter((p) => p.life > 0);
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera): void {
    for (const p of this.list) {
      const pr = cam.project(p.x, p.y, p.z);
      const r = Math.max(0.6, p.size * cam.ppm * pr.s);
      if (pr.sx < -r || pr.sx > cam.width + r || pr.sy < -r || pr.sy > cam.height + r) continue;
      const t = p.life / p.maxLife;
      switch (p.kind) {
        case 'mist':
        case 'smoke': {
          const cloud = ctx.createRadialGradient(pr.sx, pr.sy, 0, pr.sx, pr.sy, r);
          cloud.addColorStop(0, `rgba(232,232,236,${(p.kind === 'mist' ? 0.12 : 0.44) * t})`);
          cloud.addColorStop(1, 'rgba(232,232,236,0)');
          ctx.fillStyle = cloud;
          break;
        }
        case 'dust':
          ctx.fillStyle = `rgba(150,125,90,${0.5 * t})`;
          break;
        case 'blackSmoke':
          ctx.fillStyle = `rgba(30,28,30,${0.5 * t})`;
          break;
        case 'fire':
          ctx.fillStyle = t > 0.6 ? `rgba(255,236,150,${t})` : `rgba(255,${Math.round(90 + 200 * t)},40,${t})`;
          break;
        case 'spark':
          ctx.fillStyle = `rgba(255,210,120,${t})`;
          break;
        case 'debris':
          ctx.fillStyle = `rgba(60,60,64,${Math.min(1, t * 2)})`;
          ctx.fillRect(pr.sx - r, pr.sy - r * 0.5, r * 2, r);
          continue;
      }
      ctx.beginPath();
      ctx.arc(pr.sx, pr.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
