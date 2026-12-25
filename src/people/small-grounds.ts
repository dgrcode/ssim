/**
 * The table of the ground of each moon, of Pluto, and of Charon: its relief and color features, its loose objects, and its small details.
 */
import { Color } from 'three';
import { MOON_LOOKS, type MoonId } from '../core/moons';
import { craters, hills, knobs, lines, mottle, patches, plates, type Feature } from './ground-features';
import type { Detail } from './ground-tile';

/**
 * The shape of a loose object. `block` is broken rock, `ice` is a sharp block of ice, `slab` is a flat plate,
 * and `round` is a stone that a liquid made round.
 */
export type StoneShape = 'block' | 'ice' | 'slab' | 'round';

export interface Stones {
  shape: StoneShape;
  color: Color;
  /** A factor on the number of stones. */
  amount: number;
  /** A factor on the size of the largest stones. */
  big?: number;
  /** From 0 (the large stones are everywhere) to 1 (they are only near rims, cliffs, and ridges). */
  gather?: number;
}

export interface SmallGround {
  /** The rise of the plain in m far from the site, so that pits and trenches can go down into it. */
  lift: number;
  /** The features, in the order in which they change the point. */
  features: readonly Feature[];
  stones: readonly Stones[];
  detail: Detail;
  /** The visible strength of the small details. */
  grit: number;
  roughness: number;
}

export const rgb = (r: number, g: number, b: number) => new Color(`rgb(${r}, ${g}, ${b})`);
/** The color of the surface of a body at its site. */
export const soilColor = (body: MoonId) => rgb(...(MOON_LOOKS[body].color as [number, number, number]));
const shade = (body: MoonId, factor: number) => soilColor(body).multiplyScalar(factor);

interface Cratering {
  /** A factor on the number of craters. */
  amount?: number;
  /** A factor on their depth. */
  depth?: number;
  rim?: Color;
  floor?: Color;
  seed?: number;
}

/** Craters in four sizes, from 2 m to 430 m of radius. */
function cratered({ amount = 1, depth = 1, rim, floor, seed = 161 }: Cratering = {}): Feature[] {
  return ([
    [26, 2.5, 8, 0.21, 0.6, 70, 115],
    [90, 9, 32, 0.19, 0.6, 90, 230],
    [300, 35, 115, 0.15, 0.55, 170, 480],
    [1100, 140, 430, 0.1, 0.65, 450, 1300],
  ] as const).map(([cell, min, max, deep, chance, from, to], i) =>
    craters({ cell, radius: [min, max], depth: deep * depth, chance: Math.min(0.92, chance * amount), seed: seed + i * 1000, start: [from, to], rim, floor }),
  );
}

/** Large hills that start outside the flat area of a site. */
const far = (height: number, period = 850) => hills(period, height, 167, [600, 1500]);
const near = (height: number) => hills(120, height, 164, [70, 320]);

const LUMPY: Detail = { pits: 420, lumps: 0.012, cracks: 0, stones: 500 };
const ICY: Detail = { pits: 90, lumps: 0.01, cracks: 0.0015, stones: 260 };

const rocks = (body: MoonId, amount = 1, extra: Partial<Stones> = {}): Stones => ({ shape: 'block', color: shade(body, 0.82), amount, gather: 0.5, ...extra });
const ice = (body: MoonId, amount = 0.6, extra: Partial<Stones> = {}): Stones => ({ shape: 'ice', color: soilColor(body).lerp(rgb(222, 232, 242), 0.45), amount, gather: 0.5, ...extra });

/** The ground of a body with ice and craters. */
function frozen(body: MoonId, more: Partial<SmallGround> & { craters?: Cratering } = {}): SmallGround {
  const { craters: cratering, features = [], ...rest } = more;
  return {
    lift: 40,
    features: [near(2), far(35), ...cratered({ rim: shade(body, 1.3), floor: shade(body, 0.82), ...cratering }), ...features, mottle(0.16, 181)],
    stones: [ice(body)],
    detail: LUMPY,
    grit: 0.8,
    roughness: 0.85,
    ...rest,
  };
}

export const SMALL_GROUNDS: Record<MoonId, SmallGround> = {
  phobos: frozen('phobos', { stones: [rocks('phobos', 1.2)] }),
  deimos: frozen('deimos', { stones: [rocks('deimos', 0.9)] }),
  // Io has no impact craters: volcanoes cover them. Sulfur is yellow, orange, and white, and new lava is black.
  io: {
    lift: 6,
    features: [
      near(2.5),
      far(30, 1400),
      patches({ color: rgb(204, 128, 48), period: 420, cover: 0.44, seed: 201, soft: 0.05 }),
      patches({ color: rgb(214, 196, 108), period: 170, cover: 0.34, seed: 202, soft: 0.02 }),
      patches({ color: rgb(230, 228, 214), period: 210, cover: 0.3, seed: 203, soft: 0.015 }),
      patches({ color: rgb(152, 78, 50), period: 900, cover: 0.2, seed: 204, soft: 0.07, amount: 0.85 }),
      patches({ color: rgb(176, 148, 82), period: 520, cover: 0.34, seed: 205, step: 11, soft: 0.012, amount: 0.35, start: [120, 280] }),
      patches({ color: rgb(150, 118, 70), period: 520, cover: 0.18, seed: 205, step: 9, soft: 0.012, amount: 0.3, start: [160, 320] }),
      patches({ color: rgb(48, 40, 32), period: 330, cover: 0.24, seed: 206, step: 2.2, soft: 0.008, stretch: 2.6, angle: 0.7, start: [60, 130] }),
      knobs({ cell: 1900, radius: [260, 520], rise: 0.4, chance: 0.3, seed: 207, start: [900, 1800], color: rgb(150, 110, 70) }),
      mottle(0.14, 208),
    ],
    stones: [{ shape: 'block', color: rgb(120, 96, 58), amount: 0.35, gather: 0.85 }, { shape: 'slab', color: rgb(62, 52, 42), amount: 0.25, gather: 0.6 }],
    detail: { pits: 0, lumps: 0.012, cracks: 0, stones: 110 },
    grit: 0.6,
    roughness: 0.9,
  },
  // Europa has few craters. Its landforms are double ridges, red-brown cracks, and regions of broken plates.
  europa: {
    lift: 14,
    features: [
      near(1.5),
      patches({ color: rgb(196, 198, 194), period: 700, cover: 0.55, seed: 211, soft: 0.12 }),
      patches({ color: rgb(132, 100, 76), period: 380, cover: 0.2, seed: 212, soft: 0.06, amount: 0.55 }),
      plates({ cell: 95, height: 10, seed: 213, start: [90, 210], edge: rgb(116, 80, 60), top: rgb(198, 200, 196), cover: 0.42, region: 1000 }),
      lines({ profile: 'double', angle: 0.35, spacing: 1100, width: 150, height: 24, seed: 214, start: [110, 300], wander: 220, bend: 1900, tint: { color: rgb(140, 96, 72), reach: 1.2, amount: 0.62 } }),
      lines({ profile: 'double', angle: 1.95, spacing: 620, width: 66, height: 13, seed: 215, start: [90, 220], wander: 110, bend: 800, length: 2400, tint: { color: rgb(136, 88, 60), reach: 1.5, amount: 0.8 } }),
      lines({ profile: 'double', angle: -0.75, spacing: 230, width: 22, height: 3.5, seed: 216, start: [60, 130], wander: 50, bend: 320, length: 900, tint: { color: rgb(150, 104, 76), reach: 1.4, amount: 0.8 } }),
      lines({ profile: 'crack', angle: 1.1, spacing: 390, width: 12, height: 6, seed: 217, start: [70, 140], wander: 70, bend: 450, length: 1100, tint: { color: rgb(104, 66, 48), reach: 2.2, amount: 0.9 } }),
      mottle(0.14, 218),
    ],
    stones: [ice('europa', 0.7, { color: rgb(196, 198, 196), gather: 0.85 }), ice('europa', 0.35, { shape: 'slab', color: rgb(178, 172, 160), big: 1.8, gather: 0.7 })],
    detail: { pits: 4, lumps: 0.008, cracks: 0.0012, stones: 90 },
    grit: 0.65,
    roughness: 0.7,
  },
  // Ganymede has bands of parallel grooves in bright ice, between old dark ground with craters.
  ganymede: {
    lift: 30,
    features: [
      near(2),
      far(25),
      patches({ color: rgb(132, 122, 104), period: 1500, cover: 0.45, seed: 221, soft: 0.02 }),
      ...cratered({ amount: 0.45, depth: 0.8, rim: rgb(222, 222, 212), floor: rgb(150, 144, 128), seed: 222 }),
      lines({ profile: 'grooves', count: 7, angle: 0.5, spacing: 720, width: 290, height: 14, seed: 223, start: [70, 180], wander: 130, bend: 1900, length: 5200, tint: { color: rgb(206, 204, 190), reach: 1.05, amount: 0.85 } }),
      lines({ profile: 'grooves', count: 9, angle: -0.95, spacing: 1600, width: 390, height: 11, seed: 224, start: [160, 380], wander: 170, bend: 2300, length: 3200, tint: { color: rgb(194, 190, 176), reach: 1.05, amount: 0.8 } }),
      mottle(0.14, 225),
    ],
    stones: [ice('ganymede', 0.7)],
    detail: { pits: 220, lumps: 0.011, cracks: 0.001, stones: 260 },
    grit: 0.8,
    roughness: 0.8,
  },
  // Callisto is full of craters. Dark dust covers its low ground, and bright knobs of ice stand above it.
  callisto: {
    lift: 40,
    features: [
      near(2.5),
      far(30),
      patches({ color: rgb(62, 54, 42), period: 520, cover: 0.68, seed: 231, soft: 0.12, amount: 0.92 }),
      ...cratered({ amount: 1.1, rim: rgb(196, 198, 188), floor: rgb(78, 70, 58), seed: 232 }),
      knobs({ cell: 190, radius: [14, 62], rise: 0.75, chance: 0.4, seed: 233, start: [85, 180], color: rgb(226, 230, 224) }),
      mottle(0.16, 234),
    ],
    stones: [rocks('callisto', 0.7, { color: rgb(98, 90, 76), gather: 0.3 }), ice('callisto', 0.45, { color: rgb(214, 220, 216), gather: 0.95 })],
    detail: LUMPY,
    grit: 0.85,
    roughness: 0.88,
  },
  mimas: frozen('mimas'),
  enceladus: frozen('enceladus', { craters: { amount: 0.2 }, detail: ICY }),
  tethys: frozen('tethys'),
  dione: frozen('dione'),
  rhea: frozen('rhea'),
  titan: frozen('titan', { stones: [ice('titan', 1, { shape: 'round' })], craters: { amount: 0 } }),
  iapetus: frozen('iapetus'),
  miranda: frozen('miranda'),
  ariel: frozen('ariel'),
  umbriel: frozen('umbriel'),
  titania: frozen('titania'),
  oberon: frozen('oberon'),
  triton: frozen('triton', { craters: { amount: 0.1 }, detail: ICY }),
  pluto: frozen('pluto'),
  charon: frozen('charon'),
};
