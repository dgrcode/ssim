import { Color } from 'three';
import type { Node } from 'three/webgpu';
import { float, mx_noise_float, vec3, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { MOON_PAD_RADIUS } from '../vehicle/layout';
import { litMaterial } from './materials';
import { rockGeometry } from './moon-rocks';
import { createPlanetGround } from './planet-ground';
import { rockKind } from './scatter';
import { paintGeometry, type Ground } from './terrain';
import type { Paint } from './terrain-grid';
import { hash2, noise } from './terrain-height';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Layers of craters. `cell` is the mean distance in m, `radius` the range of the radius in m, and `depth` the depth relative to the radius.
 * A layer starts at `from` m from the site center and is complete at `to`.
 */
/** One size of craters. See `CRATERS`. */
export interface CraterLayer {
  cell: number;
  radius: readonly [number, number];
  depth: number;
  chance: number;
  seed: number;
}

const CRATERS = [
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
function scarp(x: number, z: number): number {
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

/** The mean of these colors must agree with `SITE_COLOR` in `src/space/mercury.ts`. */
const MERCURY_COLORS = { soil: new Color(0x6c6359), dark: new Color(0x554d46), bright: new Color(0x877d70), cliff: new Color(0x5f564d) };

const mercuryColor: Paint = (x, z, _height, out) => {
  out.copy(MERCURY_COLORS.soil).lerp(MERCURY_COLORS.dark, smooth(0.45, 0.85, noise(x / 140, z / 140, 81)) * 0.7);
  out.lerp(MERCURY_COLORS.bright, smooth(0.55, 0.9, noise(x / 31, z / 31, 82)) * 0.45);
  const d = Math.hypot(x, z);
  const rim = Math.max(...CRATERS.map((layer) => craterLayer(x, z, layer).rim * smooth(layer.from, layer.to, d)));
  out.lerp(MERCURY_COLORS.bright, rim * rim * 0.6);
  const up = scarp(x, z);
  return out.lerp(MERCURY_COLORS.cliff, 4 * up * (1 - up));
};

/** Kinds of rocks. Sizes are half of the width in m. See `Kind` for `count` and `reach`. */
const ROCKS = [
  { count: 4000, reach: 200, min: 0.02, max: 0.2, detail: 1, seeds: [501, 502] },
  { count: 1200, reach: 650, min: 0.1, max: 0.55, detail: 2, seeds: [511, 512, 513] },
  { count: 350, reach: 1700, min: 0.5, max: 3, detail: 5, seeds: [521, 522, 523] },
] as const;

function mercuryRocks(place: Node<'vec3'>, lowQuality: boolean) {
  const grain = mx_noise_float(place.mul(6)).mul(0.18).add(mx_noise_float(place.mul(23)).mul(0.14)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(0.95));
  return ROCKS.flatMap(({ count, reach, min, max, detail, seeds }) =>
    seeds.map((seed) =>
      rockKind({
        count: (count * (lowQuality ? 0.4 : 1)) / seeds.length, reach, seed, min, max, flat: [0.5, 0.9], rise: [-0.1, 0.25], material,
        geometry: paintGeometry(rockGeometry(seed, lowQuality ? Math.ceil(detail / 2) : detail), (y) => new Color(0x6a625b).lerp(MERCURY_COLORS.soil, smooth(0.35, 0.8, y) * 0.7)),
        free: (x, z, size) => Math.hypot(x, z) > MOON_PAD_RADIUS + 4 + size,
        look: (_x, _z, random) => 0.8 + random() * 0.4,
      }),
    ),
  );
}

const grainOf = (place: Node<'vec3'>) =>
  mx_noise_float(place.mul(4.3)).mul(0.11)
    .add(mx_noise_float(place.mul(0.4)).mul(0.09))
    .add(mx_noise_float(place.mul(17)).mul(0.11))
    .add(1);

/** Builds the visible ground of Mercury. */
export function buildMercuryTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  return createPlanetGround(site, radius, lowQuality, {
    ground: { relief: mercuryRelief, paint: mercuryColor, material: (color, place) => litMaterial(color.mul(grainOf(place)), float(0.98)) },
    pad: (x, z) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity),
    kinds: (place) => mercuryRocks(place, lowQuality),
    fade: [4000, 9000],
    skin: (place) => ({ material: (shade) => litMaterial(shade.mul(grainOf(place)), float(0.98)) }),
  });
}
