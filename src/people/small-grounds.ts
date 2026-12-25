/**
 * The table of the ground of each moon, of Pluto, and of Charon: its relief and color features, its loose objects, and its small details.
 */
import { Color } from 'three';
import { MOON_LOOKS, type MoonId } from '../core/moons';
import { craters, hills, mottle, type Feature } from './ground-features';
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
const ICY: Detail = { pits: 90, lumps: 0.01, cracks: 0.006, stones: 260 };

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
  io: frozen('io', { stones: [rocks('io', 0.5)], craters: { amount: 0 } }),
  europa: frozen('europa', { craters: { amount: 0.05 } }),
  ganymede: frozen('ganymede'),
  callisto: frozen('callisto'),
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
