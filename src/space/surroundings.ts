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

export const SURROUNDINGS: Record<Exclude<BodyId, 'sun'>, Surroundings> = {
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
};
