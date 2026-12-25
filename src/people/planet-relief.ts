/** The heights of the grounds of Mercury and Mars. This file has no graphics code, so a worker can use it. */
import { smooth } from './ground-features';
import { hash2, noise } from './terrain-height';

/** One size of craters. `cell` is the mean distance in m, `radius` is the range of the radius in m, and `depth` is relative to the radius. */
export interface CraterLayer {
  cell: number;
  radius: readonly [number, number];
  depth: number;
  chance: number;
  seed: number;
}

/** The craters of Mercury. A layer starts at `from` m from the site center and is complete at `to`. */
export const CRATERS = [
  { cell: 46, radius: [3, 13], depth: 0.16, chance: 0.55, from: 55, to: 110, seed: 61 },
  { cell: 210, radius: [20, 70], depth: 0.13, chance: 0.5, from: 150, to: 420, seed: 62 },
  { cell: 850, radius: [90, 300], depth: 0.1, chance: 0.5, from: 600, to: 1300, seed: 63 },
] as const;

/** The height of the craters of one layer, and how near the point is to a rim, from 0 to 1. */
export function craterLayer(x: number, z: number, { cell, radius: [min, max], depth, chance, seed }: CraterLayer) {
  const cx = Math.floor(x / cell);
  const cz = Math.floor(z / cell);
  let height = 0;
  let rim = 0;
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      if (hash2(i, j, seed) > chance) continue;
      const r = min + (max - min) * hash2(i, j, seed + 100) ** 2;
      const q = Math.hypot(x - (i + hash2(i, j, seed + 200)) * cell, z - (j + hash2(i, j, seed + 300)) * cell) / r;
      if (q >= 1.8) continue;
      const lip = r * depth * 0.35;
      height += q < 1 ? lip * q ** 4 - r * depth * Math.min(1, 1.4 * (1 - q * q)) : lip * (1 - (q - 1) / 0.8) ** 2;
      rim = Math.max(rim, 1 - Math.abs(q - 1) / 0.8);
    }
  }
  return { height, rim };
}

/** How far a point is up the long cliff west of the site, from 0 (at the foot) to 1 (at the top). */
export function scarp(x: number, z: number): number {
  const line = -1150 + 260 * Math.sin(z / 900 + 0.6) + 190 * (noise(z / 520, 0.5, 71) - 0.5) + 60 * (noise(z / 110, 0.5, 72) - 0.5);
  return smooth(0, 150, line - x);
}

/** Smooth plains with craters, and a long cliff. The height is never below zero. */
export function mercuryRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  if (d < 40) return 0;
  // The plain rises away from the pad, so that the craters can go down into it.
  let height = smooth(50, 160, d) * 3 + smooth(150, 480, d) * 9 + smooth(flat, flat + 800, d) * (38 + noise(x / 800, z / 800, 64) * 14);
  height += smooth(90, 300, d) * noise(x / 120, z / 120, 65) * 1.6;
  for (const layer of CRATERS) height += smooth(layer.from, layer.to, d) * craterLayer(x, z, layer).height;
  height += scarp(x, z) * (115 + 35 * noise(z / 700, 0.5, 73)) * smooth(5200, 3200, Math.abs(z));
  return Math.max(0, height);
}

/** Dunes near the site, and worn hills with flat tops farther away. The height is never below zero. */
export function marsRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const bend = noise(x / 90, z / 90, 41) * 5;
  const ripples = (0.5 + 0.5 * Math.sin((x * 0.8 + z * 0.35) / 9 + bend)) * 0.45 * noise(x / 60, z / 60, 42);
  const dunes = smooth(90, 260, d) * (ripples + noise(x / 130, z / 130, 43) * 2.4);
  const swell = smooth(flat, flat + 900, d) * noise(x / 700, z / 700, 44) * 28;
  const shape = noise(x / 1500, z / 1500, 45) * 0.7 + noise(x / 420, z / 420, 46) * 0.3;
  const mesa = smooth(0.5, 0.66, shape) * (170 + 60 * noise(x / 300, z / 300, 47)) * smooth(1700, 3400, d);
  return dunes + swell + mesa;
}
