import { Color, IcosahedronGeometry, type BufferGeometry } from 'three';
import type { Node } from 'three/webgpu';
import { exp, float, mix, modelViewMatrix, mx_noise_float, normalViewGeometry, output, positionView, smoothstep, texture, uniform, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import type { MoonId } from '../core/moons';
import type { Site } from '../core/sites';
import { MOON_PAD_RADIUS } from '../vehicle/layout';
import { smooth, type Surface } from './ground-features';
import { createDetailTile, TILE_SLOPE } from './ground-tile';
import { litMaterial } from './materials';
import { rockGeometry } from './moon-rocks';
import { createPlanetGround } from './planet-ground';
import { rockKind } from './scatter';
import { SMALL_GROUNDS, soilColor, type Stones, type StoneShape } from './small-grounds';
import { paintGeometry, type Ground } from './terrain';
import type { Paint } from './terrain-grid';
import { EXTENT, hash2 } from './terrain-height';

/** The height in m below which the ground is bent up, so that it stays above zero. */
const SOFT_FLOOR = 2;

/**
 * The relief and the color of the ground of a body. Both come from one calculation of the features,
 * so `paint` at the position of the last call of `relief` costs almost nothing.
 */
export function smallSurface(body: MoonId) {
  const { features, lift } = SMALL_GROUNDS[body];
  const soil = soilColor(body);
  const at: Surface = { x: NaN, z: NaN, d: 0, height: 0, color: new Color(), rubble: 0, grooved: 0 };
  const point = (x: number, z: number): Surface => {
    if (x === at.x && z === at.z) return at;
    at.x = x;
    at.z = z;
    at.d = Math.hypot(x, z);
    at.height = smooth(90, 200, at.d) * 2 + smooth(160, 500, at.d) * 9 + smooth(500, 1500, at.d) * lift;
    at.rubble = 0;
    at.grooved = 0;
    at.color.copy(soil);
    for (const feature of features) feature(at);
    const fade = smooth(40, 90, at.d);
    if (at.height < SOFT_FLOOR) at.height = SOFT_FLOOR * Math.exp((at.height - SOFT_FLOOR) / SOFT_FLOOR);
    at.height *= fade;
    return at;
  };
  return point;
}

/** The height of the ground of a body above its mean radius. It is zero near the site and never below zero. */
export function smallRelief(body: MoonId) {
  const point = smallSurface(body);
  return (x: number, z: number): number => point(x, z).height;
}

/** The loose objects of one shape, in three sizes. Sizes are half of the width in m. See `Kind` for `count` and `reach`. */
const SIZES = [
  { count: 3500, reach: 200, min: 0.02, max: 0.2, detail: 1, seeds: [601, 602] },
  { count: 1000, reach: 650, min: 0.1, max: 0.55, detail: 2, seeds: [611, 612, 613] },
  { count: 300, reach: 1700, min: 0.5, max: 3, detail: 5, seeds: [621, 622, 623] },
] as const;

/** Round stones are small and near each other, as on the pictures of Huygens. */
const PEBBLES = [
  { count: 2600, reach: 55, min: 0.04, max: 0.13, detail: 1, seeds: [601, 602] },
  { count: 1400, reach: 240, min: 0.07, max: 0.28, detail: 1, seeds: [611, 612] },
] as const;

const SHAPES: Record<StoneShape, { flat: readonly [number, number]; rise: readonly [number, number]; roughness: number; geometry(seed: number, detail: number): BufferGeometry }> = {
  block: { flat: [0.5, 0.95], rise: [-0.1, 0.25], roughness: 0.95, geometry: rockGeometry },
  ice: { flat: [0.65, 1.25], rise: [-0.05, 0.35], roughness: 0.42, geometry: (seed, detail) => rockGeometry(seed, Math.ceil(detail / 2)) },
  slab: { flat: [0.16, 0.34], rise: [0.1, 0.5], roughness: 0.55, geometry: (seed, detail) => rockGeometry(seed, Math.ceil(detail / 2)) },
  round: { flat: [0.55, 0.8], rise: [-0.1, 0.25], roughness: 0.7, geometry: (_seed, detail) => new IcosahedronGeometry(1, Math.min(2, detail)) },
};

function stones(body: MoonId, place: Node<'vec3'>, lowQuality: boolean, point: (x: number, z: number) => Surface) {
  const soil = soilColor(body);
  const grain = mx_noise_float(place.mul(6)).mul(0.16).add(mx_noise_float(place.mul(23)).mul(0.12)).add(1);
  return SMALL_GROUNDS[body].stones.flatMap(({ shape, color, amount, big = 1, gather = 0, below = Infinity }: Stones, group) => {
    const look = SHAPES[shape];
    const material = litMaterial(vec3(vertexColor()).mul(grain), float(look.roughness));
    return (shape === 'round' ? PEBBLES : SIZES).flatMap(({ count, reach, min, max, detail, seeds }, size) =>
      seeds.map((seed) =>
        rockKind({
          count: (count * amount * (lowQuality ? 0.4 : 1)) / seeds.length,
          reach, seed: seed + group * 40, min,
          max: size === 0 ? max : max * big,
          flat: look.flat, rise: look.rise, material,
          geometry: paintGeometry(look.geometry(seed, lowQuality ? Math.ceil(detail / 2) : detail), (y) => color.clone().lerp(soil, smooth(0.35, 0.8, y) * 0.4)),
          free(x, z, r) {
            if (Math.hypot(x, z) <= MOON_PAD_RADIUS + 4 + r) return false;
            if (below < Infinity && point(x, z).height > below) return false;
            return size === 0 || hash2(Math.floor(x * 16), Math.floor(z * 16), seed) < 1 - gather + gather * point(x, z).rubble * 1.6;
          },
          look: (_x, _z, random) => 0.8 + random() * 0.4,
        }),
      ),
    );
  });
}

/**
 * The widths in m and the turns in rad of the two places where the detail tile is, and the distances in m between which each one fades.
 */
const LAYERS = [
  { width: 9.3, turn: 0.45, fade: [35, 120], strength: 0.8 },
  { width: 47, turn: 1.9, fade: [250, 900], strength: 1 },
] as const;
/** The width in m of the tile that only changes the brightness of the far ground. */
const BROAD = 331;

/** The brightness and the normal of the small details of the ground. */
function details(body: MoonId, place: Node<'vec3'>) {
  const { detail, grit } = SMALL_GROUNDS[body];
  const tile = texture(createDetailTile(detail));
  const distance = positionView.length();
  let brightness: Node<'float'> = float(1).add(tile.sample(place.xz.div(BROAD)).b.sub(0.5).mul(0.5 * grit));
  let east: Node<'float'> = float(0);
  let south: Node<'float'> = float(0);
  for (const { width, turn, fade: [from, to], strength } of LAYERS) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const { x, z } = place;
    const value = tile.sample(vec2(x.mul(c).add(z.mul(s)), z.mul(c).sub(x.mul(s))).div(width));
    const near = smoothstep(from, to, distance).oneMinus();
    brightness = brightness.add(value.b.sub(0.5).mul(near.mul(0.7).add(0.15)).mul(grit));
    const gu = value.r.sub(0.5).mul(2 * TILE_SLOPE);
    const gv = value.g.sub(0.5).mul(2 * TILE_SLOPE);
    const gain = near.mul(strength * grit);
    east = east.add(gu.mul(c).sub(gv.mul(s)).mul(gain));
    south = south.add(gu.mul(s).add(gv.mul(c)).mul(gain));
  }
  const tilt = modelViewMatrix.mul(vec4(east.negate(), 0, south.negate(), 0)) as unknown as Node<'vec4'>;
  return { brightness, normal: normalViewGeometry.add(tilt.xyz).normalize() };
}

/** The radiance of the haze of Titan at the horizon. It agrees with `HORIZON` in `src/space/titan.ts`. */
const TITAN_HAZE = vec3(0.46, 0.22, 0.045);
/** The distance in m at which the haze of Titan hides about two thirds of the ground. */
const TITAN_VISIBILITY = 30000;

/** The radius in m of the ground on a body. A small body has a near horizon, so its ground is smaller. */
export const smallExtent = (radius: number) => Math.min(EXTENT, Math.max(2500, radius * 0.35));

/** Builds the visible ground of a moon or of Pluto. */
export function buildSmallTerrain(body: MoonId, site: Site, radius: number, lowQuality: boolean): Ground {
  const extent = smallExtent(radius);
  const daylight = uniform(1);
  const point = smallSurface(body);
  const paint: Paint = (x, z, _height, out) => out.copy(point(x, z).color);
  const lit = (base: Node<'vec3'>, place: Node<'vec3'>) => {
    const { brightness, normal } = details(body, place);
    const material = litMaterial(base.mul(brightness), float(SMALL_GROUNDS[body].roughness));
    material.normalNode = normal;
    if (body === 'titan') {
      const hidden = exp(positionView.length().div(-TITAN_VISIBILITY)).oneMinus();
      material.outputNode = vec4(mix(output.rgb, TITAN_HAZE.mul(daylight), hidden), output.a);
    }
    return material;
  };
  return createPlanetGround(site, radius, lowQuality, {
    ground: { relief: (x, z) => point(x, z).height, paint, material: lit },
    extent,
    pad: (x, z) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity),
    kinds: (place) => stones(body, place, lowQuality, smallSurface(body)),
    fade: [Math.min(4000, extent * 0.45), Math.min(9000, extent)],
    skin: (place) => ({ material: (color) => lit(color, place) }),
    ...(body === 'titan' && {
      setSunHeight: (sine: number) => {
        daylight.value = 0.02 + 0.98 * smooth(-0.25, 0.5, sine);
      },
    }),
  });
}
