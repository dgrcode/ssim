import type { BodyId } from './types';

/** The bodies that the shared globe and the shared ground draw: the small bodies other than the Moon of Earth. */
export type MoonId =
  | 'pluto' | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'mimas' | 'enceladus' | 'tethys' | 'dione' | 'rhea' | 'titan' | 'iapetus'
  | 'miranda' | 'ariel' | 'umbriel' | 'titania' | 'oberon' | 'triton' | 'charon';

/** The look that the globe and the ground of a body share. */
export interface MoonLook {
  /** The mean color of the surface in sRGB, from 0 to 255. */
  color: readonly [number, number, number];
  /** True when `public/textures` has the maps `4k_<id>.jpg` and `1k_<id>.jpg`. Without them, the globe has a calculated pattern. */
  mapped: boolean;
}

const look = (red: number, green: number, blue: number): MoonLook => ({ color: [red, green, blue], mapped: false });

export const MOON_LOOKS: Record<MoonId, MoonLook> = {
  pluto: look(188, 160, 134),
  phobos: look(105, 96, 90),
  deimos: look(128, 116, 104),
  io: look(196, 170, 92),
  europa: look(188, 176, 156),
  ganymede: look(140, 130, 118),
  callisto: look(102, 92, 82),
  mimas: look(166, 164, 160),
  enceladus: look(228, 232, 236),
  tethys: look(196, 194, 190),
  dione: look(170, 168, 164),
  rhea: look(166, 162, 156),
  titan: look(122, 92, 58),
  iapetus: look(132, 116, 96),
  miranda: look(142, 142, 144),
  ariel: look(160, 156, 150),
  umbriel: look(98, 96, 96),
  titania: look(138, 128, 120),
  oberon: look(128, 112, 102),
  triton: look(188, 170, 164),
  charon: look(140, 134, 130),
};

export const MOON_IDS = Object.keys(MOON_LOOKS) as MoonId[];

export const isMoon = (id: BodyId): id is MoonId => id in MOON_LOOKS;
