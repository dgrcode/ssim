import { seeded } from './look';

/** Texels along each side of the rock tile. */
export const ROCK_TILE = 64;
/** The largest slope that the rock tile can hold, for a tile with a width of 1. */
export const ROCK_SLOPE = 6;

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise from -1 to 1 that repeats after `period` cells. */
function lattice(period: number, random: () => number) {
  const values = Float32Array.from({ length: period ** 3 }, () => random() * 2 - 1);
  const wrap = (v: number) => ((v % period) + period) % period;
  const at = (x: number, y: number, z: number) => values[(wrap(z) * period + wrap(y)) * period + wrap(x)]!;
  return (x: number, y: number, z: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const u = ease(x - ix);
    const v = ease(y - iy);
    const w = ease(z - iz);
    const row = (j: number, k: number) => at(ix, iy + j, iz + k) * (1 - u) + at(ix + 1, iy + j, iz + k) * u;
    const layer = (k: number) => row(0, k) * (1 - v) + row(1, k) * v;
    return layer(0) * (1 - w) + layer(1) * w;
  };
}

/**
 * A solid rock texture that repeats in three directions: rough stone, cracks, and small round pits.
 * Each texel has the slope in x, y, and z (0.5 is flat, the range is `ROCK_SLOPE`) and the height.
 */
export function buildRockTile(): Uint8Array<ArrayBuffer> {
  const size = ROCK_TILE;
  const random = seeded(77);
  const octaves = ([[4, 0.03], [8, 0.018], [16, 0.01]] as const).map(([period, amount]) => ({ period, amount, noise: lattice(period, random) }));
  const cracks = lattice(5, random);
  const height = new Float32Array(size ** 3);
  for (let k = 0, n = 0; k < size; k++) {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++, n++) {
        const at = (period: number) => [(i / size) * period, (j / size) * period, (k / size) * period] as const;
        let h = -0.035 * Math.max(0, 1 - Math.abs(cracks(...at(5))) * 9);
        for (const { period, amount, noise } of octaves) h += noise(...at(period)) * amount;
        height[n] = h;
      }
    }
  }
  const wrap = (v: number) => (v + size) % size;
  const index = (i: number, j: number, k: number) => (wrap(k) * size + wrap(j)) * size + wrap(i);
  for (let pit = 0; pit < 60; pit++) {
    const r = 1.8 + random() ** 3 * 4.5;
    const [x, y, z] = [random() * size, random() * size, random() * size];
    const reach = Math.ceil(r);
    for (let k = -reach; k <= reach; k++) {
      for (let j = -reach; j <= reach; j++) {
        for (let i = -reach; i <= reach; i++) {
          const d = Math.hypot(Math.floor(x) + i - x, Math.floor(y) + j - y, Math.floor(z) + k - z) / r;
          if (d < 1) height[index(Math.floor(x) + i, Math.floor(y) + j, Math.floor(z) + k)]! -= ((1 - d * d) * r * 0.5) / size;
        }
      }
    }
  }
  const out = new Uint8Array(size ** 3 * 4);
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const slope = (a: number, b: number) => byte((((height[a]! - height[b]!) * size) / 2 / ROCK_SLOPE) * 0.5 + 0.5);
  for (let k = 0, n = 0; k < size; k++) {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++, n++) {
        out[n * 4] = slope(index(i + 1, j, k), index(i - 1, j, k));
        out[n * 4 + 1] = slope(index(i, j + 1, k), index(i, j - 1, k));
        out[n * 4 + 2] = slope(index(i, j, k + 1), index(i, j, k - 1));
        out[n * 4 + 3] = byte(height[n]! * 5 + 0.5);
      }
    }
  }
  return out;
}

export type RockShape = (x: number, y: number, z: number) => number;

/** The distance from the center of a rock to its surface, for a unit direction. Broken flat faces with worn edges make the rock. */
export function rockShape(seed: number): RockShape {
  const random = seeded(seed);
  const faces = Array.from({ length: 13 }, () => {
    const y = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    return { x: Math.cos(a) * flat, y, z: Math.sin(a) * flat, d: 0.62 + random() * 0.36 };
  });
  const lumps = lattice(16, random);
  const wear = 9 + random() * 9;
  return (x, y, z) => {
    let sum = 0.98 ** -wear;
    for (const f of faces) {
      const facing = x * f.x + y * f.y + z * f.z;
      if (facing > 0) sum += (facing / f.d) ** wear;
    }
    const lump = lumps(x * 1.6 + 8, y * 1.6 + 8, z * 1.6 + 8) * 0.09 + lumps(x * 4 + 8, y * 4 + 8, z * 4 + 8) * 0.045 + lumps(x * 7.9 + 8, y * 7.9 + 8, z * 7.9 + 8) * 0.018;
    return sum ** (-1 / wear) * (1 + lump);
  };
}
