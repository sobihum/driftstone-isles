// Deterministic randomness for a seed: a small fast PRNG plus smooth value noise and fractal
// noise. The same seed always grows the same isles, trees and crystals.

/** Mulberry32: `createRandom(seed)` returns a function giving floats in [0, 1). */
export function createRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
  next.pick = (list) => list[Math.min(list.length - 1, Math.floor(next() * list.length))];
  next.chance = (p) => next() < p;
  return next;
}

const smooth = (t) => t * t * (3 - 2 * t);
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

/** Smooth value noise over the plane, seeded from `random`. */
export function createNoise(random) {
  const perm = new Uint8Array(512);
  const values = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    perm[i] = i;
    values[i] = random();
  }
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const t = perm[i];
    perm[i] = perm[j];
    perm[j] = t;
  }
  for (let i = 0; i < 256; i += 1) perm[i + 256] = perm[i];

  const sample = (xi, zi) => values[perm[(perm[xi & 255] + (zi & 255)) & 255]];

  const noise2 = (x, z) => {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const tx = fade(x - xi);
    const tz = fade(z - zi);
    return lerp(
      lerp(sample(xi, zi), sample(xi + 1, zi), tx),
      lerp(sample(xi, zi + 1), sample(xi + 1, zi + 1), tx),
      tz,
    );
  };

  /** Two octaves of value noise, recentred to roughly [-1, 1]. */
  const fbm2 = (x, z, octaves = 4) => {
    let sum = 0;
    let amp = 0.55;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o += 1) {
      sum += (noise2(x * freq, z * freq) * 2 - 1) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  };

  return { noise2, fbm2, smooth, lerp };
}
