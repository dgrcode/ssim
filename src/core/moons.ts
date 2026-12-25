import type { BodyId } from './types';

/** The bodies that the shared globe and the shared ground draw: the small bodies other than the Moon of Earth. */
export type MoonId =
  | 'pluto' | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'mimas' | 'enceladus' | 'tethys' | 'dione' | 'rhea' | 'titan' | 'iapetus'
  | 'miranda' | 'ariel' | 'umbriel' | 'titania' | 'oberon' | 'triton' | 'charon';

/** The look that the globe and the ground of a body share. */
export interface MoonLook {
  /** The color of the surface at the site in sRGB, from 0 to 255. It agrees with the map there. */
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
const look = (color: Rgb, second: Rgb, craters: number, patches: number): MoonLook => ({ color, second, craters, patches, mapped: true });

export const MOON_LOOKS: Record<MoonId, MoonLook> = {
  pluto: look([232, 212, 196], [66, 40, 34], 0.5, 0.7),
  phobos: look([136, 132, 120], [109, 102, 93], 1.0, 0.3),
  deimos: look([132, 128, 119], [151, 146, 133], 0.5, 0.3),
  io: look([184, 170, 122], [158, 96, 64], 0.05, 0.8),
  europa: look([151, 142, 123], [112, 84, 63], 0.08, 0.6),
  ganymede: look([173, 167, 147], [119, 110, 95], 0.7, 0.8),
  callisto: look([138, 134, 123], [203, 207, 198], 1.0, 0.3),
  mimas: look([188, 187, 180], [165, 164, 158], 1.0, 0.2),
  enceladus: look([186, 187, 184], [168, 176, 178], 0.3, 0.3),
  tethys: look([158, 160, 155], [137, 137, 131], 0.8, 0.3),
  dione: look([166, 169, 162], [209, 215, 209], 0.8, 0.4),
  rhea: look([196, 189, 179], [222, 217, 209], 0.9, 0.3),
  titan: look([91, 86, 75], [46, 43, 41], 0.0, 0.7),
  iapetus: look([161, 160, 152], [60, 49, 39], 0.8, 0.2),
  miranda: look([169, 171, 170], [129, 130, 132], 0.6, 0.7),
  ariel: look([173, 175, 174], [138, 137, 135], 0.6, 0.4),
  umbriel: look([158, 160, 159], [132, 133, 136], 0.9, 0.3),
  titania: look([168, 168, 170], [141, 139, 142], 0.7, 0.3),
  oberon: look([162, 164, 164], [122, 117, 116], 0.9, 0.3),
  triton: look([173, 167, 148], [140, 155, 144], 0.1, 0.6),
  charon: look([176, 177, 172], [146, 132, 124], 0.7, 0.3),
};

export const MOON_IDS = Object.keys(MOON_LOOKS) as MoonId[];

export const isMoon = (id: BodyId): id is MoonId => id in MOON_LOOKS;
