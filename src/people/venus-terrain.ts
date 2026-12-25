import { Color } from 'three';
import type { Node } from 'three/webgpu';
import { exp, float, mix, mx_noise_float, output, positionView, smoothstep as step, texture, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { EARTH_LANDING_SPOT, MOON_PAD_RADIUS, SHIP_LANDING_OFFSET } from '../vehicle/layout';
import { litMaterial } from './materials';
import { rockGeometry } from './moon-rocks';
import { createPlanetGround } from './planet-ground';
import { rockKind } from './scatter';
import { createSlabTile, TILE_WIDTH } from './slab-tile';
import { paintGeometry, type Ground } from './terrain';
import type { Paint } from './terrain-grid';
import { noise } from './terrain-height';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Flat volcanic plains with low steps of rock, and worn ridges far away. The height is never below zero. */
export function venusRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const ledges = smooth(130, 220, d) * smooth(0.55, 0.62, noise(x / 38, z / 38, 61)) * 0.7;
  const swell = smooth(90, 500, d) * noise(x / 240, z / 240, 62) * 4 + smooth(flat, flat + 900, d) * noise(x / 800, z / 800, 63) * 22;
  const ridge = smooth(0.52, 0.8, noise(x / 1400, z / 1400, 64) * 0.75 + noise(x / 330, z / 330, 65) * 0.25) * 210 * smooth(1800, 3800, d);
  return ledges + swell + ridge;
}

/** The mean of these colors must agree with `GROUND_COLOR` in `src/space/venus.ts`. */
const VENUS_COLORS = { basalt: new Color(0x6a625a), dark: new Color(0x4b4540), soil: new Color(0x746050) };
/** The radiance of the haze at the horizon. It agrees with `HORIZON` in `src/space/venus.ts`. */
const VENUS_HAZE = vec3(0.62, 0.29, 0.075);
/** The distance in m at which the haze hides about two thirds of the ground. It agrees with `VISIBILITY` in `src/space/venus.ts`. */
const VISIBILITY = 22000;

const venusColor: Paint = (x, z, _height, out) => {
  out.copy(VENUS_COLORS.basalt).lerp(VENUS_COLORS.dark, smooth(0.4, 0.8, noise(x / 60, z / 60, 71)) * 0.8);
  return out.lerp(VENUS_COLORS.soil, smooth(0.55, 0.85, noise(x / 17, z / 17, 72)) * 0.6);
};

/** The scales at which the grain of the slab tile appears again. They are not whole numbers, so that the repeats do not line up. */
const COARSE = 0.093;
const FINE = 3.95;

/** Plates of flat rock, and broken stones. Sizes are half of the width in m. See `Kind` for `count` and `reach`. */
const ROCKS = [
  { count: 2900, reach: 135, min: 0.25, max: 1.5, flat: [0.07, 0.16], detail: 4, seeds: [501, 502, 503, 504] },
  { count: 4000, reach: 170, min: 0.03, max: 0.2, flat: [0.25, 0.6], detail: 1, seeds: [511, 512] },
  { count: 550, reach: 1150, min: 0.6, max: 3.5, flat: [0.15, 0.45], detail: 4, seeds: [521, 522, 523] },
] as const;

/** Rocks smaller than this, in m, have a simpler shape. */
const SMALL_ROCK = 0.6;
const SMALL_DETAIL = 2;

function venusRocks(place: Node<'vec3'>, lowQuality: boolean) {
  const grain = mx_noise_float(place.mul(5)).mul(0.2).add(mx_noise_float(place.mul(21)).mul(0.14)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(0.95));
  return ROCKS.flatMap(({ count, reach, min, max, flat, detail, seeds }) =>
    seeds.flatMap((seed) => {
      const fine = lowQuality ? Math.ceil(detail / 2) : detail;
      const split = fine > SMALL_DETAIL ? Math.cbrt(Math.max(0, (SMALL_ROCK - min) / (max - min))) : 0;
      const kind = (triangles: number, sizes: readonly [number, number], number: number) =>
        rockKind({
          count: (count * (lowQuality ? 0.4 : 1)) / seeds.length, reach, seed: number, min, max, sizes, flat, depth: [0.65, 1], rise: [-0.15, 0.35], material,
          geometry: paintGeometry(rockGeometry(seed, triangles), (y) => VENUS_COLORS.dark.clone().lerp(VENUS_COLORS.basalt, smooth(0.1, 0.8, y))),
          free: (x, z, size) => Math.hypot(x, z) > MOON_PAD_RADIUS + 3 + size && Math.hypot(x - SHIP_LANDING_OFFSET, z) > 13 + size && Math.hypot(x - EARTH_LANDING_SPOT.x, z - EARTH_LANDING_SPOT.z) > 10 + size,
          look: (_x, _z, random) => 0.75 + random() * 0.45,
        });
      return [...(split > 0 ? [kind(SMALL_DETAIL, [0, split], seed + 1000)] : []), kind(fine, [split, 1], seed)];
    }),
  );
}

/** Builds the visible ground of Venus. */
export function buildVenusTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  const daylight = uniform(1);
  const tile = texture(createSlabTile());
  const near = step(25, 110, positionView.length()).oneMinus();
  const hidden = exp(positionView.length().div(-VISIBILITY)).oneMinus();
  const patternOf = (place: Node<'vec3'>) => {
    const at = place.xz.div(TILE_WIDTH);
    const slabs = tile.sample(at).toVar();
    const crack = step(0.02, 0.12, slabs.r).oneMinus().mul(near).mul(0.55);
    const grainAt = (value: Node<'float'>) => value.mul(2).sub(1);
    const grain = grainAt(slabs.g).mul(0.12)
      .add(grainAt(tile.sample(at.mul(COARSE)).g).mul(0.12))
      .add(grainAt(tile.sample(at.mul(FINE)).g).mul(0.1).mul(near))
      .add(1);
    // Loose grit is only near the cracks between the slabs.
    const grit = step(0.05, 0.45, slabs.r).oneMinus().mul(0.75).add(0.25);
    return { shade: grain.mul(crack.oneMinus()), grit };
  };
  const hazed = (base: Node<'vec3'>) => {
    const material = litMaterial(base, float(0.95));
    material.outputNode = vec4(mix(output.rgb, VENUS_HAZE.mul(daylight), hidden), output.a);
    return material;
  };
  return createPlanetGround(site, radius, lowQuality, {
    ground: { relief: venusRelief, paint: venusColor, material: (color, place) => hazed(color.mul(patternOf(place).shade)) },
    pad: (x, z) => (Math.hypot(x, z) < MOON_PAD_RADIUS || Math.hypot(x - SHIP_LANDING_OFFSET, z) < 13 ? 0.1 : -Infinity),
    kinds: (place) => venusRocks(place, lowQuality),
    fade: [4000, 9000],
    skin: (place) => {
      const { shade: pattern, grit } = patternOf(place);
      return { material: (shade) => hazed(shade.mul(pattern)), grip: grit };
    },
    setSunHeight: (sine) => {
      daylight.value = 0.035 + 0.965 * smooth(-0.2, 0.45, sine);
    },
  });
}
