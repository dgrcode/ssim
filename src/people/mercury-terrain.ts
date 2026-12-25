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
import { smooth } from './ground-features';
import { craterLayer, CRATERS, mercuryRelief, scarp } from './planet-relief';
import { noise } from './terrain-height';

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
