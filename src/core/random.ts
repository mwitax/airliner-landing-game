/** Small, fast seeded PRNG returning values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic hash of an integer cell (and an optional salt) to [0, 1). */
export function hash01(i: number, salt = 0): number {
  let h = Math.imul((i | 0) ^ Math.imul(salt | 0, 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 1D value noise in [-1, 1]. */
export class Noise1D {
  private readonly values: Float32Array;

  constructor(seed: number, size = 512) {
    const rnd = mulberry32(seed);
    this.values = new Float32Array(size);
    for (let i = 0; i < size; i++) this.values[i] = rnd() * 2 - 1;
  }

  sample(t: number): number {
    const n = this.values.length;
    const i0 = Math.floor(t);
    const f = t - i0;
    const a = this.values[((i0 % n) + n) % n];
    const b = this.values[(((i0 + 1) % n) + n) % n];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  }

  /** Sum of `octaves` layers, normalised back to roughly [-1, 1]. */
  fractal(t: number, octaves = 3): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let freq = 1;
    for (let o = 0; o < octaves; o++) {
      sum += this.sample(t * freq + o * 37.1) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }
}
