import { Color, IcosahedronGeometry } from 'three';
import type { Node } from 'three/webgpu';
import { exp, float, mix, mx_noise_float, output, positionView, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import { MOON_LOOKS, type MoonId } from '../core/moons';
import type { Site } from '../core/sites';
import { MOON_PAD_RADIUS } from '../vehicle/layout';
import { litMaterial } from './materials';
import { craterLayer, type CraterLayer } from './mercury-terrain';
import { rockGeometry } from './moon-rocks';
import { createPlanetGround } from './planet-ground';
import { rockKind } from './scatter';
import { paintGeometry, type Ground } from './terrain';
import type { Paint } from './terrain-grid';
import { EXTENT, noise } from './terrain-height';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The shape and the loose objects of the ground of a body. The colors and the number of craters come from `MOON_LOOKS`.
 * `block` is a sharp block of rock, `ice` a block of water ice or nitrogen ice, and `pebble` a round stone of water ice.
 */
interface SmallGround {
  /** The height of the hills far from the site in m. */
  hills: number;
  /** The height in m of long narrow ridges in the ice. */
  ridges: number;
  /** The height in m of long dunes. */
  dunes: number;
  stones: 'block' | 'ice' | 'pebble';
  /** A factor on the number of stones. */
  amount: number;
}

const rocky: SmallGround = { hills: 30, ridges: 0, dunes: 0, stones: 'block', amount: 1 };
const icy: SmallGround = { hills: 25, ridges: 0, dunes: 0, stones: 'ice', amount: 0.6 };

export const SMALL_GROUNDS: Record<MoonId, SmallGround> = {
  pluto: { ...icy, hills: 60, amount: 0.4 },
  phobos: { ...rocky, hills: 14, amount: 1.2 },
  deimos: { ...rocky, hills: 7, amount: 0.7 },
  io: { ...rocky, hills: 45, amount: 0.5 },
  europa: { ...icy, hills: 8, ridges: 22, amount: 0.8 },
  ganymede: { ...icy, ridges: 14 },
  callisto: { ...icy, hills: 35, amount: 0.8 },
  mimas: { ...icy, hills: 40 },
  enceladus: { ...icy, hills: 10, ridges: 14, amount: 1 },
  tethys: { ...icy },
  dione: { ...icy, ridges: 10 },
  rhea: { ...icy, hills: 35 },
  titan: { hills: 12, ridges: 0, dunes: 9, stones: 'pebble', amount: 1 },
  iapetus: { ...icy, hills: 55 },
  miranda: { ...icy, hills: 50, ridges: 20 },
  ariel: { ...icy, ridges: 16 },
  umbriel: { ...icy, hills: 30 },
  titania: { ...icy, ridges: 10 },
  oberon: { ...icy, hills: 40 },
  triton: { ...icy, hills: 8, ridges: 6, amount: 0.5 },
  charon: { ...icy, hills: 35, ridges: 8 },
};

const CRATERS: readonly (CraterLayer & { from: number; to: number })[] = [
  { cell: 46, radius: [3, 13], depth: 0.16, chance: 0.55, from: 75, to: 130, seed: 161 },
  { cell: 210, radius: [20, 70], depth: 0.13, chance: 0.5, from: 150, to: 420, seed: 162 },
  { cell: 850, radius: [90, 300], depth: 0.1, chance: 0.5, from: 600, to: 1300, seed: 163 },
];

/** A narrow line where the noise crosses its middle value, from 0 to 1. */
const crest = (x: number, z: number, seed: number) => Math.max(0, 1 - Math.abs(noise(x, z, seed) - 0.5) * 9) ** 2;

/** How near a point is to the top of a ridge, from 0 to 1. The ridges cross in two directions. */
const ridgeAt = (x: number, z: number) => Math.max(crest((x + z * 0.4) / 260, (z - x * 0.4) / 900, 165), crest((x - z * 0.7) / 800, (z + x * 0.7) / 210, 166));

/** The height of the ground of a body above its mean radius. It is zero near the site and never below zero. */
export function smallRelief(body: MoonId) {
  const { hills, ridges, dunes } = SMALL_GROUNDS[body];
  const { craters } = MOON_LOOKS[body];
  const layers = CRATERS.map((layer) => ({ ...layer, depth: layer.depth * craters, chance: layer.chance * (0.4 + 0.6 * craters) }));
  return (x: number, z: number, flat: number): number => {
    const d = Math.hypot(x, z);
    if (d < 40) return 0;
    let height = (smooth(90, 200, d) * 2 + smooth(160, 500, d) * 10) * craters;
    height += smooth(90, 400, d) * noise(x / 130, z / 130, 164) * Math.min(3, hills * 0.08) + smooth(flat, flat + 900, d) * noise(x / 800, z / 800, 167) * hills;
    for (const layer of layers) height += smooth(layer.from, layer.to, d) * craterLayer(x, z, layer).height;
    if (ridges) height += smooth(100, 350, d) * ridgeAt(x, z) * ridges;
    if (dunes) height += smooth(90, 300, d) * Math.max(0, Math.sin((x * 0.94 + z * 0.34) / 55 + noise(x / 400, z / 400, 168) * 5)) ** 2 * dunes;
    return Math.max(0, height);
  };
}

const colorOf = ([r, g, b]: readonly [number, number, number]) => new Color(`rgb(${r}, ${g}, ${b})`);

/** The colors of the ground. The mean is `MOON_LOOKS.color`, which the globe shows at the site. */
function palette(body: MoonId) {
  const look = MOON_LOOKS[body];
  const soil = colorOf(look.color);
  return { soil, dark: soil.clone().lerp(colorOf(look.second), 0.4).multiplyScalar(0.85), bright: soil.clone().multiplyScalar(1.25), other: colorOf(look.second) };
}

function paint(body: MoonId): Paint {
  const colors = palette(body);
  const { ridges, dunes } = SMALL_GROUNDS[body];
  const { patches } = MOON_LOOKS[body];
  return (x, z, _height, out) => {
    out.copy(colors.soil).lerp(colors.dark, smooth(0.45, 0.85, noise(x / 140, z / 140, 181)) * 0.7);
    out.lerp(colors.bright, smooth(0.55, 0.9, noise(x / 31, z / 31, 182)) * 0.4);
    const d = Math.hypot(x, z);
    out.lerp(colors.other, smooth(0.6, 0.8, noise(x / 320, z / 320, 183)) * patches * smooth(60, 160, d) * 0.6);
    const rim = Math.max(...CRATERS.map((layer) => craterLayer(x, z, layer).rim * smooth(layer.from, layer.to, d)));
    out.lerp(colors.bright, rim * rim * MOON_LOOKS[body].craters * 0.5);
    if (ridges) out.lerp(colors.other, ridgeAt(x, z) * smooth(100, 350, d) * 0.5);
    if (dunes) out.lerp(colors.other, Math.max(0, Math.sin((x * 0.94 + z * 0.34) / 55 + noise(x / 400, z / 400, 168) * 5)) * smooth(90, 300, d) * 0.6);
    return out;
  };
}

/** Kinds of stones. Sizes are half of the width in m. See `Kind` for `count` and `reach`. */
const ROCKS = [
  { count: 3500, reach: 200, min: 0.02, max: 0.2, detail: 1, seeds: [601, 602] },
  { count: 1000, reach: 650, min: 0.1, max: 0.55, detail: 2, seeds: [611, 612, 613] },
  { count: 300, reach: 1700, min: 0.5, max: 3, detail: 5, seeds: [621, 622, 623] },
] as const;

function stones(body: MoonId, place: Node<'vec3'>, lowQuality: boolean) {
  const { stones: shape, amount } = SMALL_GROUNDS[body];
  const colors = palette(body);
  const stone = shape === 'block' ? colors.dark : shape === 'ice' ? colors.soil.clone().lerp(new Color(0xdfe8f2), 0.45) : colors.soil.clone().lerp(new Color(0xc9b9a0), 0.35);
  const grain = mx_noise_float(place.mul(6)).mul(0.16).add(mx_noise_float(place.mul(23)).mul(0.12)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(shape === 'block' ? 0.95 : 0.6));
  // Dunes have only small pebbles.
  const kinds = shape === 'pebble' ? ROCKS.slice(0, 2) : ROCKS;
  return kinds.flatMap(({ count, reach, min, max, detail, seeds }) =>
    seeds.map((seed) =>
      rockKind({
        count: (count * amount * (lowQuality ? 0.4 : 1)) / seeds.length, reach, seed, min, max: shape === 'pebble' ? max * 0.5 : max,
        flat: shape === 'pebble' ? [0.55, 0.8] : [0.5, 0.95], rise: [-0.1, 0.25], material,
        geometry: paintGeometry(
          shape === 'pebble' ? new IcosahedronGeometry(1, lowQuality ? 1 : 2) : rockGeometry(seed, lowQuality ? Math.ceil(detail / 2) : detail),
          (y) => stone.clone().lerp(colors.soil, smooth(0.35, 0.8, y) * 0.5),
        ),
        free: (x, z, size) => Math.hypot(x, z) > MOON_PAD_RADIUS + 4 + size,
        look: (_x, _z, random) => 0.85 + random() * 0.35,
      }),
    ),
  );
}

const grainOf = (place: Node<'vec3'>) =>
  mx_noise_float(place.mul(4.3)).mul(0.09)
    .add(mx_noise_float(place.mul(0.4)).mul(0.08))
    .add(mx_noise_float(place.mul(17)).mul(0.09))
    .add(1);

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
  const lit = (base: Node<'vec3'>) => {
    const material = litMaterial(base, float(SMALL_GROUNDS[body].stones === 'ice' ? 0.85 : 0.98));
    if (body === 'titan') {
      const hidden = exp(positionView.length().div(-TITAN_VISIBILITY)).oneMinus();
      material.outputNode = vec4(mix(output.rgb, TITAN_HAZE.mul(daylight), hidden), output.a);
    }
    return material;
  };
  return createPlanetGround(site, radius, lowQuality, {
    ground: { relief: smallRelief(body), paint: paint(body), material: (color, place) => lit(color.mul(grainOf(place))) },
    extent,
    pad: (x, z) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity),
    kinds: (place) => stones(body, place, lowQuality),
    fade: [Math.min(4000, extent * 0.45), Math.min(9000, extent)],
    skin: (place) => ({ material: (shade) => lit(shade.mul(grainOf(place))) }),
    ...(body === 'titan' && {
      setSunHeight: (sine: number) => {
        daylight.value = 0.02 + 0.98 * smooth(-0.25, 0.5, sine);
      },
    }),
  });
}
