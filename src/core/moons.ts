import type { BodyId } from './types';

/** The bodies that the shared globe and the shared ground draw: the small bodies other than the Moon of Earth. */
export type MoonId =
  | 'pluto' | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'mimas' | 'enceladus' | 'tethys' | 'dione' | 'rhea' | 'titan' | 'iapetus'
  | 'miranda' | 'ariel' | 'umbriel' | 'titania' | 'oberon' | 'triton' | 'charon';

/** The look that the globe and the ground of a body share. */
export interface MoonLook {
  /** The mean color of the surface in sRGB, from 0 to 255. */
  color: readonly [number, number, number];
  /** The color of the large regions of a different material, in sRGB from 0 to 255. */
  second: readonly [number, number, number];
  /** How many craters the surface has, from 0 to 1. */
  craters: number;
  /** How much of the second color the globe shows, from 0 to 1. */
  patches: number;
  /** True when `public/textures` has the maps `4k_<id>.jpg` and `1k_<id>.jpg`. Without them, the globe has a calculated pattern. */
  mapped: boolean;
}

type Rgb = MoonLook['color'];
const look = (color: Rgb, second: Rgb, craters: number, patches: number): MoonLook => ({ color, second, craters, patches, mapped: false });

export const MOON_LOOKS: Record<MoonId, MoonLook> = {
  pluto: look([188, 160, 134], [120, 88, 68], 0.5, 0.7),
  phobos: look([105, 96, 90], [84, 74, 70], 1.0, 0.3),
  deimos: look([128, 116, 104], [146, 132, 116], 0.5, 0.3),
  io: look([196, 170, 92], [168, 96, 48], 0.05, 0.8),
  europa: look([188, 176, 156], [140, 104, 80], 0.08, 0.6),
  ganymede: look([140, 130, 118], [96, 86, 76], 0.7, 0.8),
  callisto: look([102, 92, 82], [150, 142, 132], 1.0, 0.3),
  mimas: look([166, 164, 160], [146, 144, 140], 1.0, 0.2),
  enceladus: look([228, 232, 236], [206, 218, 228], 0.3, 0.3),
  tethys: look([196, 194, 190], [170, 166, 160], 0.8, 0.3),
  dione: look([170, 168, 164], [214, 214, 212], 0.8, 0.4),
  rhea: look([166, 162, 156], [188, 186, 182], 0.9, 0.3),
  titan: look([122, 92, 58], [62, 46, 32], 0.0, 0.7),
  iapetus: look([176, 166, 150], [52, 40, 30], 0.8, 0.2),
  miranda: look([142, 142, 144], [108, 108, 112], 0.6, 0.7),
  ariel: look([160, 156, 150], [128, 122, 116], 0.6, 0.4),
  umbriel: look([98, 96, 96], [82, 80, 82], 0.9, 0.3),
  titania: look([138, 128, 120], [116, 106, 100], 0.7, 0.3),
  oberon: look([128, 112, 102], [96, 80, 72], 0.9, 0.3),
  triton: look([188, 170, 164], [152, 158, 160], 0.1, 0.6),
  charon: look([140, 134, 130], [116, 100, 94], 0.7, 0.3),
};

export const MOON_IDS = Object.keys(MOON_LOOKS) as MoonId[];

export const isMoon = (id: BodyId): id is MoonId => id in MOON_LOOKS;
