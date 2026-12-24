import type { BodyId } from '../core/types';

/** A value at J2000 and its change per Julian century. */
export type Linear = readonly [number, number];

/** JPL approximate Keplerian elements, J2000 ecliptic. Lengths in au and angles in degrees. */
export interface OrbitElements {
  semiMajorAxis: Linear;
  eccentricity: Linear;
  inclination: Linear;
  meanLongitude: Linear;
  perihelionLongitude: Linear;
  ascendingNode: Linear;
}

/**
 * How a body moves.
 * - `fixed`: at the world origin.
 * - `kepler`: an orbit around the Sun. With `companion`, the elements describe the barycenter of the two bodies.
 * - `lunar`: the lunar theory, relative to Earth.
 */
export type Motion =
  | { kind: 'fixed' }
  | { kind: 'kepler'; elements: OrbitElements; companion?: { id: BodyId; massRatio: number } }
  | { kind: 'lunar'; parent: BodyId };

/** A periodic term of the IAU rotation model. `argument` is degrees at J2000 and degrees per day. */
export interface RotationTerm {
  argument: Linear;
  rightAscension?: number;
  declination?: number;
  meridian?: number;
}

/** The IAU rotation model in degrees: the pole in equatorial J2000, and the prime meridian angle per day. */
export interface Rotation {
  poleRightAscension: Linear;
  poleDeclination: Linear;
  meridian: number;
  meridianPerDay: number;
  meridianPerCentury?: number;
  /** True when the meridian angle follows Universal Time and not Terrestrial Time. */
  universalTime?: boolean;
  terms?: RotationTerm[];
}

export const MOTIONS: Record<BodyId, Motion> = {
  sun: { kind: 'fixed' },
  earth: {
    kind: 'kepler',
    companion: { id: 'moon', massRatio: 81.3005682 },
    elements: {
      semiMajorAxis: [1.00000261, 0.00000562],
      eccentricity: [0.01671123, -0.00004392],
      inclination: [-0.00001531, -0.01294668],
      meanLongitude: [100.46457166, 35999.37244981],
      perihelionLongitude: [102.93768193, 0.32327364],
      ascendingNode: [0, 0],
    },
  },
  moon: { kind: 'lunar', parent: 'earth' },
  mercury: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [0.38709927, 0.00000037],
      eccentricity: [0.20563593, 0.00001906],
      inclination: [7.00497902, -0.00594749],
      meanLongitude: [252.2503235, 149472.67411175],
      perihelionLongitude: [77.45779628, 0.16047689],
      ascendingNode: [48.33076593, -0.12534081],
    },
  },
  venus: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [0.72333566, 0.0000039],
      eccentricity: [0.00677672, -0.00004107],
      inclination: [3.39467605, -0.0007889],
      meanLongitude: [181.9790995, 58517.81538729],
      perihelionLongitude: [131.60246718, 0.00268329],
      ascendingNode: [76.67984255, -0.27769418],
    },
  },
  mars: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [1.52371034, 0.00001847],
      eccentricity: [0.0933941, 0.00007882],
      inclination: [1.84969142, -0.00813131],
      meanLongitude: [-4.55343205, 19140.30268499],
      perihelionLongitude: [-23.94362959, 0.44441088],
      ascendingNode: [49.55953891, -0.29257343],
    },
  },
};

export const ROTATIONS: Record<BodyId, Rotation> = {
  sun: { poleRightAscension: [286.13, 0], poleDeclination: [63.87, 0], meridian: 84.176, meridianPerDay: 14.1844 },
  earth: {
    poleRightAscension: [0, -0.641], poleDeclination: [90, -0.557],
    meridian: 190.46061837, meridianPerDay: 360.98564736629, meridianPerCentury: -0.64, universalTime: true,
  },
  moon: {
    poleRightAscension: [269.9949, 0.0031], poleDeclination: [66.5392, 0.013], meridian: 38.3213, meridianPerDay: 13.17635815,
    terms: [
      { argument: [125.045, -0.0529921], rightAscension: -3.8787, declination: 1.5419, meridian: 3.561 },
      { argument: [250.089, -0.1059842], rightAscension: -0.1204, declination: 0.0239, meridian: 0.1208 },
      { argument: [260.008, 13.0120009], rightAscension: 0.07, declination: -0.0278, meridian: -0.0642 },
      { argument: [176.625, 13.3407154], rightAscension: -0.0172, declination: 0.0068, meridian: 0.0158 },
      { argument: [357.529, 0.9856003], meridian: 0.0252 },
      { argument: [311.589, 26.4057084], rightAscension: 0.0072, declination: -0.0029, meridian: -0.0066 },
      { argument: [134.963, 13.064993], declination: 0.0009, meridian: -0.0047 },
      { argument: [276.617, 0.3287146], meridian: -0.0046 },
      { argument: [34.226, 1.7484877], meridian: 0.0028 },
      { argument: [15.134, -0.1589763], rightAscension: -0.0052, declination: 0.0008, meridian: 0.0052 },
      { argument: [119.743, 0.0036096], meridian: 0.004 },
      { argument: [239.961, 0.1643573], meridian: 0.0019 },
      { argument: [25.053, 12.9590088], rightAscension: 0.0043, declination: -0.0009, meridian: -0.0044 },
    ],
  },
  mercury: {
    poleRightAscension: [281.0103, -0.0328], poleDeclination: [61.4155, -0.0049], meridian: 329.5988, meridianPerDay: 6.1385108,
    terms: [
      { argument: [174.7910857, 4.092335], meridian: 0.01067257 },
      { argument: [349.5821714, 8.18467], meridian: -0.00112309 },
      { argument: [164.3732571, 12.277005], meridian: -0.0001104 },
      { argument: [339.1643429, 16.36934], meridian: -0.00002539 },
      { argument: [153.9554286, 20.461675], meridian: -0.00000571 },
    ],
  },
  venus: { poleRightAscension: [272.76, 0], poleDeclination: [67.16, 0], meridian: 160.2, meridianPerDay: -1.4813688 },
  mars: { poleRightAscension: [317.68143, -0.1061], poleDeclination: [52.8865, -0.0609], meridian: 176.63, meridianPerDay: 350.89198226 },
};
