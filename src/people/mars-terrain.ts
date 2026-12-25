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
import { marsRelief } from './planet-relief';
import { noise } from './terrain-height';

/** The mean of these colors must agree with `SITE_COLOR` in `src/space/mars.ts`. */
const MARS_COLORS = { sand: new Color(0xa87856), dark: new Color(0x855a42), bright: new Color(0xbd8f69), cliff: new Color(0x8c543a) };

const marsColor: Paint = (x, z, height, out) => {
  out.copy(MARS_COLORS.sand).lerp(MARS_COLORS.dark, smooth(0.45, 0.85, noise(x / 85, z / 85, 51)) * 0.75);
  out.lerp(MARS_COLORS.bright, smooth(0.5, 0.9, noise(x / 24, z / 24, 52)) * 0.6);
  const layers = 0.5 + 0.5 * Math.sin(height / 4.5 + noise(x / 200, z / 200, 53) * 3);
  return out.lerp(MARS_COLORS.cliff, smooth(25, 70, height) * (0.35 + 0.5 * layers));
};

/** Kinds of rocks. Sizes are half of the width in m. See `Kind` for `count` and `reach`. */
const ROCKS = [
  { count: 4800, reach: 200, min: 0.03, max: 0.22, detail: 1, seeds: [401, 402] },
  { count: 1650, reach: 620, min: 0.12, max: 0.6, detail: 2, seeds: [411, 412, 413] },
  { count: 420, reach: 1550, min: 0.5, max: 2.6, detail: 5, seeds: [421, 422, 423] },
] as const;

function marsRocks(place: Node<'vec3'>, lowQuality: boolean) {
  const grain = mx_noise_float(place.mul(6)).mul(0.18).add(mx_noise_float(place.mul(23)).mul(0.14)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(0.95));
  return ROCKS.flatMap(({ count, reach, min, max, detail, seeds }) =>
    seeds.map((seed) =>
      rockKind({
        count: (count * (lowQuality ? 0.4 : 1)) / seeds.length, reach, seed, min, max, flat: [0.5, 0.9], rise: [-0.1, 0.25], material,
        geometry: paintGeometry(rockGeometry(seed, lowQuality ? Math.ceil(detail / 2) : detail), (y) => new Color(0x6e4c3b).lerp(MARS_COLORS.sand, smooth(0.35, 0.8, y) * 0.7)),
        free: (x, z, size) => Math.hypot(x, z) > MOON_PAD_RADIUS + 4 + size,
        look: (_x, _z, random) => 0.8 + random() * 0.4,
      }),
    ),
  );
}

const grainOf = (place: Node<'vec3'>) =>
  mx_noise_float(place.mul(4.3)).mul(0.1)
    .add(mx_noise_float(place.mul(0.4)).mul(0.08))
    .add(mx_noise_float(place.mul(17)).mul(0.1))
    .add(1);

/** Builds the visible ground of Mars. */
export function buildMarsTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  return createPlanetGround(site, radius, lowQuality, {
    ground: { relief: marsRelief, paint: marsColor, material: (color, place) => litMaterial(color.mul(grainOf(place)), float(0.98)) },
    pad: (x, z) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity),
    kinds: (place) => marsRocks(place, lowQuality),
    fade: [4000, 9000],
    skin: (place) => ({ material: (shade) => litMaterial(shade.mul(grainOf(place)), float(0.98)) }),
  });
}
