/**
 * The table of the ground of each moon, of Pluto, and of Charon: its relief and color features, its loose objects, and its small details.
 */
import { Color } from 'three';
import { MOON_LOOKS, type MoonId } from '../core/moons';
import { cliff, craters, dimples, hills, knobs, lines, mottle, mountains, northTint, patches, peak, plates, valleys, type Feature } from './ground-features';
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
  /** There are no stones above this height in m. Without it, the height has no effect. */
  below?: number;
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

/** Makes all colors before this feature darker or brighter. */
const shadeAll = (factor: number): Feature => (at) => {
  at.color.multiplyScalar(factor);
};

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
  // Phobos has long parallel grooves, many craters, and loose blocks on gray dust.
  phobos: frozen('phobos', {
    lift: 30,
    craters: { amount: 1.1, rim: rgb(176, 170, 156), floor: rgb(112, 104, 92) },
    features: [
      lines({ profile: 'crack', angle: 0.4, spacing: 170, width: 40, height: 13, seed: 281, start: [55, 130], wander: 26, bend: 900, length: 2600, tint: { color: rgb(82, 74, 64), reach: 1, amount: 0.75 } }),
      lines({ profile: 'crack', angle: 0.52, spacing: 610, width: 80, height: 23, seed: 282, shift: 0.3, start: [90, 260], wander: 60, bend: 1500, tint: { color: rgb(160, 150, 136), reach: 1.5, amount: 0.5 } }),
      patches({ color: rgb(120, 98, 82), period: 380, cover: 0.35, seed: 283, soft: 0.1, amount: 0.7 }),
    ],
    stones: [rocks('phobos', 1.6, { big: 1.4, gather: 0.35 })],
  }),
  // Deimos is smoother than Phobos: loose dust fills its craters, and bright material goes down the slopes.
  deimos: {
    lift: 12,
    features: [
      near(3),
      hills(520, 28, 284, [200, 800]),
      ...cratered({ amount: 0.7, depth: 0.42, rim: rgb(186, 178, 160), floor: rgb(150, 142, 126), seed: 285 }),
      patches({ color: rgb(176, 168, 148), period: 260, cover: 0.3, seed: 286, soft: 0.09, stretch: 4, angle: 0.9 }),
      mottle(0.14, 287),
    ],
    stones: [rocks('deimos', 1.5, { big: 2.2, gather: 0, color: rgb(122, 112, 98) })],
    detail: { pits: 160, lumps: 0.012, cracks: 0, stones: 700 },
    grit: 0.8,
    roughness: 0.95,
  },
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
      lines({ profile: 'double', angle: 0.95, spacing: 5200, width: 780, height: 135, seed: 219, start: [1500, 3000], wander: 700, bend: 5200, tint: { color: rgb(142, 98, 74), reach: 1.1, amount: 0.7 } }),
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
      patches({ color: rgb(78, 70, 56), period: 520, cover: 0.66, seed: 231, soft: 0.12, amount: 0.92 }),
      ...cratered({ amount: 1.1, rim: rgb(196, 198, 188), floor: rgb(78, 70, 58), seed: 232 }),
      knobs({ cell: 190, radius: [14, 62], rise: 0.75, chance: 0.4, seed: 233, start: [85, 180], color: rgb(226, 230, 224) }),
      mottle(0.16, 234),
    ],
    stones: [rocks('callisto', 0.7, { color: rgb(98, 90, 76), gather: 0.3 }), ice('callisto', 0.45, { color: rgb(214, 220, 216), gather: 0.95 })],
    detail: LUMPY,
    grit: 0.85,
    roughness: 0.88,
  },
  // Mimas is one of the most cratered bodies: the craters cover each other.
  mimas: frozen('mimas', {
    craters: { amount: 1.5, depth: 1.25, rim: rgb(232, 232, 226), floor: rgb(150, 149, 142) },
    features: [knobs({ cell: 900, radius: [60, 170], rise: 0.55, chance: 0.3, seed: 241, start: [250, 600], color: rgb(226, 226, 220) })],
    stones: [ice('mimas', 0.8)],
  }),
  // Enceladus has fresh snow on soft hills, and blue cracks. Cassini saw many large blocks of ice.
  enceladus: {
    lift: 18,
    features: [
      near(5),
      hills(420, 34, 242, [100, 600]),
      patches({ color: rgb(212, 218, 222), period: 600, cover: 0.5, seed: 243, soft: 0.14 }),
      craters({ cell: 340, radius: [30, 100], depth: 0.07, chance: 0.3, seed: 244, start: [200, 500] }),
      lines({ profile: 'crack', angle: 0.5, spacing: 340, width: 17, height: 11, seed: 245, start: [60, 140], wander: 70, bend: 520, length: 1300, tint: { color: rgb(140, 176, 194), reach: 2, amount: 0.85 } }),
      lines({ profile: 'crack', angle: -0.9, spacing: 560, width: 9, height: 5, seed: 246, start: [60, 140], wander: 60, bend: 340, length: 800, tint: { color: rgb(150, 182, 200), reach: 2.4, amount: 0.8 } }),
      lines({ profile: 'double', angle: 1.35, spacing: 1500, width: 190, height: 36, seed: 247, shift: 0.5, start: [160, 420], wander: 200, bend: 1500, tint: { color: rgb(158, 186, 198), reach: 1, amount: 0.6 } }),
      mottle(0.07, 248),
    ],
    stones: [ice('enceladus', 1.3, { color: rgb(226, 234, 240), big: 1.7, gather: 0.55 })],
    detail: { pits: 30, lumps: 0.012, cracks: 0.001, stones: 160 },
    grit: 0.6,
    roughness: 0.6,
  },
  // Ithaca Chasma on Tethys is a very long valley with walls of ice.
  tethys: frozen('tethys', {
    lift: 40,
    craters: { amount: 0.8, rim: rgb(214, 216, 210), floor: rgb(128, 129, 122) },
    features: [valleys({ angle: 0.25, spacing: 5200, width: 820, height: 150, seed: 251, wander: 320, bend: 2600, start: [100, 300], tint: { color: rgb(222, 228, 228), reach: 1, amount: 0.85 } })],
  }),
  // The "wispy terrain" of Dione is bright cliffs of ice.
  dione: frozen('dione', {
    craters: { amount: 0.75, rim: rgb(206, 208, 200), floor: rgb(140, 142, 136) },
    features: [
      lines({ profile: 'scarp', angle: 0.3, spacing: 1100, width: 330, height: 85, seed: 252, shift: 0.5, start: [120, 350], wander: 190, bend: 1400, length: 3600, tint: { color: rgb(232, 236, 234), reach: 0.22, amount: 0.95 } }),
      lines({ profile: 'scarp', angle: 0.55, spacing: 430, width: 120, height: 24, seed: 253, start: [90, 220], wander: 80, bend: 700, length: 1500, tint: { color: rgb(224, 228, 226), reach: 0.25, amount: 0.9 } }),
    ],
    stones: [ice('dione', 0.8, { gather: 0.8 })],
  }),
  rhea: frozen('rhea', {
    craters: { amount: 1.15, rim: rgb(236, 232, 222), floor: rgb(162, 154, 142) },
    features: [
      patches({ color: rgb(232, 229, 220), period: 1100, cover: 0.25, seed: 254, soft: 0.09, stretch: 3, angle: 1.1, amount: 0.7 }),
      lines({ profile: 'scarp', angle: -1.2, spacing: 1900, width: 380, height: 70, seed: 255, shift: 0.5, start: [200, 500], wander: 220, bend: 1600, length: 3000, tint: { color: rgb(238, 236, 228), reach: 0.22, amount: 0.9 } }),
    ],
  }),
  // Titan has long dunes of dark organic sand, about 100 m high, and flat ground with round pebbles of water ice (Huygens).
  titan: {
    lift: 3,
    features: [
      near(1.2),
      patches({ color: rgb(118, 104, 76), period: 500, cover: 0.45, seed: 261, soft: 0.1 }),
      patches({ color: rgb(52, 45, 36), period: 260, cover: 0.24, seed: 262, soft: 0.025 }),
      lines({ profile: 'round', angle: Math.PI / 2, spacing: 1350, width: 430, height: 92, seed: 263, shift: 0.5, start: [110, 420], wander: 150, bend: 2600, tint: { color: rgb(56, 43, 30), reach: 1.05, amount: 0.92 } }),
      lines({ profile: 'round', angle: Math.PI / 2 + 0.12, spacing: 46, width: 13, height: 0.7, seed: 264, start: [60, 130], wander: 9, bend: 90, length: 240 }),
      mottle(0.14, 265),
    ],
    stones: [{ shape: 'round', color: rgb(188, 170, 128), amount: 3.2, gather: 0, below: 30 }],
    detail: { pits: 0, lumps: 0.008, cracks: 0, stones: 0 },
    grit: 0.7,
    roughness: 0.9,
  },
  // Iapetus has very dark and very bright ground side by side.
  iapetus: {
    lift: 45,
    features: [
      near(2),
      far(55),
      ...cratered({ rim: rgb(232, 232, 224), floor: rgb(112, 102, 88) }),
      patches({ color: rgb(58, 46, 36), period: 430, cover: 0.45, west: 0.86, seed: 273, soft: 0.02, amount: 0.96, stretch: 1.8, angle: 0.1 }),
      mottle(0.14, 267),
    ],
    stones: [ice('iapetus', 0.6), rocks('iapetus', 0.4, { color: rgb(70, 58, 46) })],
    detail: LUMPY,
    grit: 0.8,
    roughness: 0.85,
  },
  // Verona Rupes on Miranda is a cliff of about 20 km. Its grooves bend into sharp corners.
  miranda: frozen('miranda', {
    lift: 30,
    craters: { amount: 0.55, rim: rgb(212, 214, 212), floor: rgb(140, 141, 140) },
    features: [
      lines({ profile: 'grooves', count: 6, angle: 0.75, spacing: 1100, width: 320, height: 17, seed: 291, start: [90, 260], wander: 70, bend: 700, length: 1700, tint: { color: rgb(204, 208, 208), reach: 1.05, amount: 0.7 } }),
      lines({ profile: 'grooves', count: 5, angle: -0.8, spacing: 1100, width: 320, height: 15, seed: 292, start: [90, 260], wander: 70, bend: 700, length: 1700, tint: { color: rgb(120, 121, 124), reach: 1.05, amount: 0.6 } }),
      cliff(2300, 620, 293, rgb(226, 230, 232)),
    ],
    stones: [ice('miranda', 0.9)],
  }),
  // Ariel has long valleys with flat floors and steep walls, and fewer craters than its neighbors.
  ariel: frozen('ariel', {
    craters: { amount: 0.45, depth: 0.8, rim: rgb(222, 224, 222), floor: rgb(142, 141, 138) },
    features: [
      valleys({ angle: -0.35, spacing: 2300, width: 430, height: 125, seed: 301, wander: 260, bend: 1700, start: [90, 260], tint: { color: rgb(214, 220, 222), reach: 1, amount: 0.75 } }),
      lines({ profile: 'scarp', angle: 0.9, spacing: 900, width: 220, height: 32, seed: 302, shift: 0.5, start: [160, 380], wander: 120, bend: 900, length: 2000, tint: { color: rgb(206, 210, 210), reach: 0.25, amount: 0.8 } }),
      patches({ color: rgb(196, 198, 196), period: 800, cover: 0.3, seed: 303, soft: 0.1, amount: 0.7 }),
    ],
    stones: [ice('ariel', 0.8, { gather: 0.75 })],
  }),
  // Umbriel is dark and old: large craters cover each other, and few things are bright.
  umbriel: frozen('umbriel', {
    lift: 50,
    craters: { amount: 1.3, depth: 1.1, rim: rgb(150, 152, 154), floor: rgb(96, 98, 102) },
    features: [
      shadeAll(0.76),
      craters({ cell: 2300, radius: [320, 620], depth: 0.1, chance: 0.65, seed: 311, start: [600, 1600] }),
      patches({ color: rgb(178, 182, 184), period: 900, cover: 0.07, seed: 312, soft: 0.02, amount: 0.7 }),
    ],
    stones: [ice('umbriel', 0.5, { color: rgb(130, 134, 140) })],
  }),
  // Messina Chasma on Titania is a long valley between two faults.
  titania: frozen('titania', {
    craters: { amount: 0.8, rim: rgb(226, 222, 216), floor: rgb(136, 128, 124) },
    features: [
      valleys({ angle: 1.0, spacing: 3600, width: 560, height: 105, seed: 321, wander: 300, bend: 2100, start: [100, 300], tint: { color: rgb(218, 218, 220), reach: 1, amount: 0.8 } }),
      lines({ profile: 'scarp', angle: -0.5, spacing: 1500, width: 300, height: 45, seed: 322, shift: 0.5, start: [180, 450], wander: 160, bend: 1300, length: 2600, tint: { color: rgb(214, 214, 216), reach: 0.22, amount: 0.8 } }),
    ],
  }),
  // Oberon has craters with dark floors and bright rays, and a high mountain.
  oberon: frozen('oberon', {
    craters: { amount: 1.05, rim: rgb(216, 214, 208), floor: rgb(92, 76, 68) },
    features: [
      patches({ color: rgb(206, 204, 198), period: 240, cover: 0.2, seed: 331, soft: 0.05, stretch: 5, angle: 0.4, amount: 0.7 }),
      peak(-2100, -3500, 1400, 620, 332, rgb(196, 196, 196)),
    ],
  }),
  // Voyager 2 saw "cantaloupe" ground on Triton, double ridges, and dark streaks from its geysers.
  triton: {
    lift: 14,
    features: [
      near(1.5),
      patches({ color: rgb(194, 164, 150), period: 900, cover: 0.45, seed: 341, soft: 0.12 }),
      patches({ color: rgb(148, 164, 150), period: 600, cover: 0.3, seed: 342, soft: 0.1, amount: 0.8 }),
      dimples({ cell: 330, height: 19, seed: 343, start: [70, 200], edge: rgb(222, 212, 188) }),
      dimples({ cell: 70, height: 2.2, seed: 344, start: [55, 130], edge: rgb(198, 190, 170), cover: 0.6, region: 700 }),
      lines({ profile: 'double', angle: 0.6, spacing: 1700, width: 120, height: 17, seed: 345, shift: 0.5, start: [150, 400], wander: 200, bend: 1600, tint: { color: rgb(208, 198, 180), reach: 1.2, amount: 0.7 } }),
      patches({ color: rgb(84, 74, 66), period: 130, cover: 0.14, seed: 346, soft: 0.05, stretch: 7, angle: 0.25, amount: 0.85 }),
      mottle(0.12, 347),
    ],
    stones: [ice('triton', 0.35, { color: rgb(204, 194, 180) })],
    detail: { pits: 60, lumps: 0.01, cracks: 0.0015, stones: 200 },
    grit: 0.7,
    roughness: 0.65,
  },
  // Sputnik Planitia on Pluto is a plain of nitrogen ice in cells that turn over slowly. Mountains of water ice stand at its west edge.
  pluto: {
    lift: 10,
    features: [
      near(0.8),
      patches({ color: rgb(214, 190, 172), period: 700, cover: 0.3, seed: 351, soft: 0.12 }),
      dimples({ cell: 460, height: -6, seed: 352, start: [60, 180], edge: rgb(176, 148, 132) }),
      lines({ profile: 'round', angle: 0.2, spacing: 38, width: 11, height: 0.6, seed: 353, start: [50, 100], wander: 14, bend: 70, length: 130 }),
      knobs({ cell: 1900, radius: [90, 280], rise: 0.4, chance: 0.35, seed: 356, start: [900, 1700], color: rgb(150, 122, 110) }),
      mountains({ cell: 8000, height: [1200, 3000], cover: 0.75, seed: 354, west: 1900, color: rgb(132, 104, 94), snow: rgb(232, 222, 218) }),
      mottle(0.07, 355),
    ],
    stones: [ice('pluto', 0.3, { color: rgb(196, 178, 168), big: 2.4, gather: 0.95 })],
    detail: { pits: 70, lumps: 0.006, cracks: 0, stones: 40 },
    grit: 0.45,
    roughness: 0.6,
  },
  // Charon has gray craters, a belt of chasms, and a red-brown north.
  charon: frozen('charon', {
    craters: { amount: 0.7, rim: rgb(214, 214, 210), floor: rgb(132, 130, 128) },
    features: [
      valleys({ angle: Math.PI / 2 - 0.15, spacing: 4200, width: 700, height: 190, seed: 361, wander: 380, bend: 2300, start: [120, 340], tint: { color: rgb(206, 208, 206), reach: 1, amount: 0.7 } }),
      lines({ profile: 'crack', angle: 1.35, spacing: 560, width: 24, height: 9, seed: 362, start: [80, 200], wander: 90, bend: 600, length: 1400, tint: { color: rgb(112, 108, 106), reach: 1.4, amount: 0.7 } }),
      northTint(rgb(146, 96, 80), 300, 6500, 363),
    ],
    stones: [ice('charon', 0.7)],
  }),
};
