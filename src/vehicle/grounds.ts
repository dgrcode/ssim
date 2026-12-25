import { MOON_IDS, MOON_LOOKS, type MoonId } from '../core/moons';
import type { BodyId } from '../core/types';

/** The colors around the vehicle on one body, for reflections and for the dust below the engines. */
export interface GroundLook {
  /** The ground near the ship, and the surface from a great height. */
  ground: number;
  highGround: number;
  /** The daylight sky at the horizon and at the zenith. They have no effect without an atmosphere. */
  horizon: number;
  zenith: number;
  /** The dark and the bright color of the dust. `null` when the site has its own effects. */
  dust: readonly [number, number] | null;
  /** The light of the sunlit ground on the vehicle, relative to `ground`. */
  bounce: number;
  /** The power of each floodlight of the base at night. 0 means that the base has no floodlights. */
  floods: number;
}

const EARTH: GroundLook = { ground: 0x7b7265, highGround: 0x274a73, horizon: 0xe7ebf1, zenith: 0x90adde, dust: null, bounce: 1, floods: 0 };

/** The ground of a moon or of Pluto has the mean color of its surface. */
function smallLook(id: MoonId): GroundLook {
  const [red, green, blue] = MOON_LOOKS[id].color;
  const shade = (factor: number) => [red, green, blue].reduce((sum, c) => sum * 256 + Math.min(255, Math.round(c * factor)), 0);
  return { ...EARTH, ground: shade(0.75), highGround: shade(0.75), dust: [shade(0.65), shade(1.05)], bounce: 3, floods: 1.8 };
}

export const GROUND_LOOKS: Partial<Record<BodyId, GroundLook>> & { earth: GroundLook } = {
  earth: EARTH,
  ...(Object.fromEntries(MOON_IDS.map((id) => [id, smallLook(id)])) as Record<MoonId, GroundLook>),
  titan: { ground: 0x4f3a24, highGround: 0xa8742f, horizon: 0xb4742c, zenith: 0x8a5520, dust: [0x3a2c1c, 0x7a5e3c], bounce: 1.4, floods: 2.2 },
  moon: { ...EARTH, ground: 0x55534f, highGround: 0x55534f, dust: [0x55524e, 0xa8a29a], bounce: 3.5, floods: 1.8 },
  mercury: { ...EARTH, ground: 0x6c6359, highGround: 0x6c6359, dust: [0x5c544b, 0xa89e91], bounce: 3.5, floods: 1.8 },
  venus: { ground: 0x6b4022, highGround: 0xc9ad78, horizon: 0xd8903f, zenith: 0xf0b45a, dust: [0x4a3526, 0x8a6a4a], bounce: 2, floods: 2.2 },
  mars: { ground: 0x8f6245, highGround: 0x9a6040, horizon: 0xdcc0a0, zenith: 0xa58468, dust: [0x7a5138, 0xc79a74], bounce: 1.4, floods: 1.6 },
};
