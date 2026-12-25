import { MOON_IDS, MOON_LOOKS, type MoonId } from '../core/moons';
import type { BodyId } from '../core/types';

type Rgb = readonly [number, number, number];

/** The colors of a body and its sky, for the ambient light on the ship, the people, and the structures. */
export interface Surroundings {
  /** The color of the light that the surface reflects to a ship above it. */
  albedo: Rgb;
  /** The strength of that light. */
  bounce: number;
  /** The weak light on the night side, far from the ground, and on the ground when the body has no atmosphere. */
  night: number;
  groundNight: number;
  /** The daylight sky at the zenith, and the light that the haze adds at the horizon. */
  sky: Rgb;
  haze: Rgb;
  /** The ground below the horizon inside the atmosphere. */
  ground: Rgb;
  /** The light of the sky at night. */
  nightSky: Rgb;
  /** The altitudes in m between which the light of the sky fades out. */
  fade: readonly [number, number];
}

const NO_SKY = { sky: [0, 0, 0], haze: [0, 0, 0], ground: [0, 0, 0], nightSky: [0, 0, 0], fade: [5000, 90000] } as const;

/** The bodies without air of `MOON_LOOKS` reflect the color of their surface. */
function airless(id: MoonId): Surroundings {
  const [red, green, blue] = MOON_LOOKS[id].color.map((c) => (c / 255) ** 2.2);
  return { ...NO_SKY, albedo: [red!, green!, blue!], bounce: 0.6, night: 0.12, groundNight: 0.04 };
}

export const SURROUNDINGS: Record<Exclude<BodyId, 'sun'>, Surroundings> = {
  ...(Object.fromEntries(MOON_IDS.map((id) => [id, airless(id)])) as Record<MoonId, Surroundings>),
  titan: {
    albedo: [0.3, 0.18, 0.06], bounce: 0.8, night: 0.1, groundNight: 0.16,
    sky: [0.75, 0.43, 0.15], haze: [0.3, 0.17, 0.05], ground: [0.16, 0.1, 0.05], nightSky: [0.04, 0.024, 0.01], fade: [120000, 300000],
  },
  earth: {
    albedo: [0.12, 0.17, 0.28], bounce: 0.8, night: 0.1, groundNight: 0.1,
    sky: [0.3, 0.5, 0.95], haze: [0.35, 0.35, 0.35], ground: [0.2, 0.16, 0.12], nightSky: [0.06, 0.08, 0.13], fade: [5000, 90000],
  },
  moon: { ...NO_SKY, albedo: [0.11, 0.105, 0.1], bounce: 0.6, night: 0.12, groundNight: 0.025 },
  mercury: { ...NO_SKY, albedo: [0.11, 0.095, 0.08], bounce: 0.6, night: 0.12, groundNight: 0.04 },
  venus: {
    albedo: [0.72, 0.62, 0.4], bounce: 0.8, night: 0.1, groundNight: 0.22,
    sky: [1.15, 0.66, 0.24], haze: [0.5, 0.26, 0.08], ground: [0.3, 0.16, 0.07], nightSky: [0.07, 0.035, 0.018], fade: [62000, 80000],
  },
  mars: {
    albedo: [0.24, 0.13, 0.07], bounce: 0.7, night: 0.1, groundNight: 0.1,
    sky: [0.62, 0.44, 0.3], haze: [0.36, 0.27, 0.19], ground: [0.27, 0.14, 0.08], nightSky: [0.075, 0.065, 0.06], fade: [8000, 80000],
  },
  jupiter: {
    albedo: [0.3, 0.25, 0.2], bounce: 0.8, night: 0.1, groundNight: 0.1,
    sky: [0.45, 0.5, 0.62], haze: [0.4, 0.34, 0.26], ground: [0.36, 0.27, 0.18], nightSky: [0.03, 0.026, 0.022], fade: [0, 80000],
  },
  saturn: {
    albedo: [0.4, 0.33, 0.21], bounce: 0.8, night: 0.1, groundNight: 0.1,
    sky: [0.55, 0.53, 0.5], haze: [0.45, 0.38, 0.24], ground: [0.4, 0.31, 0.17], nightSky: [0.03, 0.027, 0.02], fade: [0, 150000],
  },
  uranus: {
    albedo: [0.22, 0.35, 0.38], bounce: 0.8, night: 0.1, groundNight: 0.1,
    sky: [0.38, 0.62, 0.72], haze: [0.3, 0.42, 0.45], ground: [0.2, 0.4, 0.45], nightSky: [0.018, 0.028, 0.032], fade: [0, 80000],
  },
  neptune: {
    albedo: [0.16, 0.27, 0.42], bounce: 0.8, night: 0.1, groundNight: 0.1,
    sky: [0.26, 0.45, 0.75], haze: [0.22, 0.32, 0.45], ground: [0.12, 0.22, 0.42], nightSky: [0.012, 0.02, 0.035], fade: [0, 60000],
  },
};
