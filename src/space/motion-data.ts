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
 * The mean elements of a satellite at J2000 (TDB). The reference plane has its pole at `pole`, as a right ascension and a declination in equatorial J2000.
 * The angles in that plane start at its ascending node on the equator of J2000.
 * The rates of the node and of the periapsis are in degrees per Julian century, and the rate of the mean longitude is in degrees per day.
 */
export interface SatelliteElements {
  pole: readonly [number, number];
  /** In m. */
  semiMajorAxis: number;
  eccentricity: number;
  /** Degrees. More than 90 means a retrograde orbit. */
  inclination: number;
  ascendingNode: Linear;
  periapsisLongitude: Linear;
  meanLongitude: Linear;
  /** A sine term of a resonance in the mean longitude: the amplitude in degrees, and the argument with its rate per century. */
  libration?: { amplitude: number; argument: Linear };
}

/**
 * How a body moves.
 * - `fixed`: at the world origin.
 * - `kepler`: an orbit around the Sun. With `companion`, the elements describe the barycenter of the two bodies.
 * - `lunar`: the lunar theory, relative to Earth.
 * - `orbit`: a precessing Kepler ellipse around the parent.
 */
export type Motion =
  | { kind: 'fixed' }
  | { kind: 'kepler'; elements: OrbitElements; companion?: { id: BodyId; massRatio: number } }
  | { kind: 'lunar'; parent: BodyId }
  | { kind: 'orbit'; parent: BodyId; elements: SatelliteElements };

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
  meridianPerDaySquared?: number;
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
  jupiter: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [5.202887, -0.00011607],
      eccentricity: [0.04838624, -0.00013253],
      inclination: [1.30439695, -0.00183714],
      meanLongitude: [34.39644051, 3034.74612775],
      perihelionLongitude: [14.72847983, 0.21252668],
      ascendingNode: [100.47390909, 0.20469106],
    },
  },
  saturn: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [9.53667594, -0.0012506],
      eccentricity: [0.05386179, -0.00050991],
      inclination: [2.48599187, 0.00193609],
      meanLongitude: [49.95424423, 1222.49362201],
      perihelionLongitude: [92.59887831, -0.41897216],
      ascendingNode: [113.66242448, -0.28867794],
    },
  },
  uranus: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [19.18916464, -0.00196176],
      eccentricity: [0.04725744, -0.00004397],
      inclination: [0.77263783, -0.00242939],
      meanLongitude: [313.23810451, 428.48202785],
      perihelionLongitude: [170.9542763, 0.40805281],
      ascendingNode: [74.01692503, 0.04240589],
    },
  },
  neptune: {
    kind: 'kepler',
    elements: {
      semiMajorAxis: [30.06992276, 0.00026291],
      eccentricity: [0.00859048, 0.00005105],
      inclination: [1.77004347, 0.00035372],
      meanLongitude: [-55.12002969, 218.45945325],
      perihelionLongitude: [44.96476227, -0.32241464],
      ascendingNode: [131.78422574, -0.00508664],
    },
  },
  // The elements of the barycenter are from table 1 of https://ssd.jpl.nasa.gov/planets/approx_pos.html.
  pluto: {
    kind: 'kepler',
    companion: { id: 'charon', massRatio: 8.196 },
    elements: {
      semiMajorAxis: [39.48211675, -0.00031596],
      eccentricity: [0.2488273, 0.0000517],
      inclination: [17.14001206, 0.00004818],
      meanLongitude: [238.92903833, 145.20780515],
      perihelionLongitude: [224.06891629, -0.04062942],
      ascendingNode: [110.30393684, -0.01183482],
    },
  },
  // Fits to JPL Horizons from 2024 to 2040. See `docs/architecture.md`.
  phobos: {
    kind: 'orbit', parent: 'mars',
    elements: {
      pole: [317.636, 52.873], semiMajorAxis: 9374.925e3, eccentricity: 0.015112, inclination: 1.0756,
      ascendingNode: [169.1966, -15917.0469], periapsisLongitude: [26.048, 15893.883], meanLongitude: [213.95993, 1128.844976532],
    },
  },
  deimos: {
    kind: 'orbit', parent: 'mars',
    elements: {
      pole: [316.592, 53.536], semiMajorAxis: 23457.631e3, eccentricity: 0.000313, inclination: 1.7686,
      ascendingNode: [56.8015, -668.193], periapsisLongitude: [306.08, 498.334], meanLongitude: [260.23048, 285.16181375],
    },
  },
  io: {
    kind: 'orbit', parent: 'jupiter',
    elements: {
      pole: [268.068, 64.506], semiMajorAxis: 421766.283e3, eccentricity: 0.004131, inclination: 0.0032,
      ascendingNode: [203.6063, -738.9594], periapsisLongitude: [50.003, -27014.27], meanLongitude: [19.94208, 203.488957878],
    },
  },
  europa: {
    kind: 'orbit', parent: 'jupiter',
    elements: {
      pole: [268.054, 64.494], semiMajorAxis: 671068.662e3, eccentricity: 0.009278, inclination: 0.4564,
      ascendingNode: [187.7887, -1203.301], periapsisLongitude: [227.31, -27005.929], meanLongitude: [214.49768, 101.374725085],
    },
  },
  ganymede: {
    kind: 'orbit', parent: 'jupiter',
    elements: {
      pole: [268.053, 64.494], semiMajorAxis: 1070439.97e3, eccentricity: 0.002079, inclination: 0.1339,
      ascendingNode: [138.4525, -506.4816], periapsisLongitude: [283.731, 213.927], meanLongitude: [221.73806, 50.317611231],
    },
  },
  callisto: {
    kind: 'orbit', parent: 'jupiter',
    elements: {
      pole: [270.208, 64.692], semiMajorAxis: 1882742.765e3, eccentricity: 0.007227, inclination: 0.8594,
      ascendingNode: [268.2812, -13.4875], periapsisLongitude: [353.604, 63.085], meanLongitude: [79.022, 21.571072402],
    },
  },
  mimas: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [40.572, 83.536], semiMajorAxis: 185531.3e3, eccentricity: 0.019595, inclination: -1.5781,
      ascendingNode: [353.462, -36507.3709], periapsisLongitude: [145.962, 36557.393], meanLongitude: [117.18649, 381.997908237], libration: { amplitude: 33.8616, argument: [110.071, 540.198] },
    },
  },
  enceladus: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [40.6, 83.5], semiMajorAxis: 238038.962e3, eccentricity: 0.004633, inclination: -0.037,
      ascendingNode: [9.4807, -12.8727], periapsisLongitude: [177.738, 12318.842], meanLongitude: [182.36543, 262.731885524],
    },
  },
  tethys: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [40.562, 83.536], semiMajorAxis: 294675.298e3, eccentricity: 0.000006, inclination: 1.0916,
      ascendingNode: [259.8449, -7226.354], periapsisLongitude: [255.308, 7193398.419], meanLongitude: [188.34932, 190.697797127], libration: { amplitude: 3.2517, argument: [342.862, 379.031] },
    },
  },
  dione: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [43.185, 82.802], semiMajorAxis: 377413.012e3, eccentricity: 0.002215, inclination: -0.8061,
      ascendingNode: [19.2476, 8.683], periapsisLongitude: [212.502, 3074.427], meanLongitude: [174.33104, 131.534931226],
    },
  },
  rhea: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [40.257, 83.557], semiMajorAxis: 527066.741e3, eccentricity: 0.001069, inclination: -0.3418,
      ascendingNode: [164.7805, -985.0367], periapsisLongitude: [168.1, 157.653], meanLongitude: [52.507, 79.690045869],
    },
  },
  titan: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [31.822, 84.678], semiMajorAxis: 1221864.87e3, eccentricity: 0.028691, inclination: 1.1453,
      ascendingNode: [35.9741, -21.4722], periapsisLongitude: [213.12, 50.514], meanLongitude: [16.30121, 22.576974468],
    },
  },
  iapetus: {
    kind: 'orbit', parent: 'saturn',
    elements: {
      pole: [288.603, 76.435], semiMajorAxis: 3560858.649e3, eccentricity: 0.028496, inclination: 7.1952,
      ascendingNode: [94.201, -12.7497], periapsisLongitude: [352.738, 5.388], meanLongitude: [200.48124, 4.537922603],
    },
  },
  miranda: {
    kind: 'orbit', parent: 'uranus',
    elements: {
      pole: [77.313, 15.172], semiMajorAxis: 129846.742e3, eccentricity: 0.001342, inclination: 4.4271,
      ascendingNode: [100.8507, -2023.9485], periapsisLongitude: [262.145, 1982.474], meanLongitude: [327.00211, 254.690801088], libration: { amplitude: 1.5955, argument: [33.654, 2638.416] },
    },
  },
  ariel: {
    kind: 'orbit', parent: 'uranus',
    elements: {
      pole: [77.109, 14.768], semiMajorAxis: 190929.525e3, eccentricity: 0.000586, inclination: -0.4596,
      ascendingNode: [330.9908, 6.9328], periapsisLongitude: [1.62, 958.599], meanLongitude: [203.08203, 142.835657845],
    },
  },
  umbriel: {
    kind: 'orbit', parent: 'uranus',
    elements: {
      pole: [77.311, 15.16], semiMajorAxis: 265992.74e3, eccentricity: 0.00383, inclination: 0.082,
      ascendingNode: [181.079, -263.8724], periapsisLongitude: [341.916, 321.913], meanLongitude: [251.25939, 86.868873084],
    },
  },
  titania: {
    kind: 'orbit', parent: 'uranus',
    elements: {
      pole: [77.21, 15.442], semiMajorAxis: 436277.647e3, eccentricity: 0.001462, inclination: 0.322,
      ascendingNode: [7.8213, 37.4637], periapsisLongitude: [222.27, 147.153], meanLongitude: [281.5367, 41.351419737],
    },
  },
  oberon: {
    kind: 'orbit', parent: 'uranus',
    elements: {
      pole: [76.735, 16.05], semiMajorAxis: 583466.121e3, eccentricity: 0.001693, inclination: 1.2269,
      ascendingNode: [33.9122, -10.6506], periapsisLongitude: [171.492, 83.273], meanLongitude: [352.62518, 26.73949009],
    },
  },
  triton: {
    kind: 'orbit', parent: 'neptune',
    elements: {
      pole: [299.371, 43.43], semiMajorAxis: 354759.091e3, eccentricity: 0.000127, inclination: 156.8549,
      ascendingNode: [177.8451, 52.4266], periapsisLongitude: [254.996, 145.542], meanLongitude: [236.4284, 61.260131103],
    },
  },
  charon: {
    kind: 'orbit', parent: 'pluto',
    elements: {
      pole: [133.023, -6.116], semiMajorAxis: 19595.764e3, eccentricity: 0.000161, inclination: 0.1286,
      ascendingNode: [352.8952, 3.6064], periapsisLongitude: [155.291, 0.266], meanLongitude: [304.12253, 56.362530722],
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
  jupiter: { poleRightAscension: [268.056595, -0.006499], poleDeclination: [64.495303, 0.002413], meridian: 284.95, meridianPerDay: 870.536 },
  saturn: { poleRightAscension: [40.589, -0.036], poleDeclination: [83.537, -0.004], meridian: 38.9, meridianPerDay: 810.7939024 },
  uranus: { poleRightAscension: [257.311, 0], poleDeclination: [-15.175, 0], meridian: 203.81, meridianPerDay: -501.1600928 },
  neptune: {
    poleRightAscension: [299.36, 0], poleDeclination: [43.46, 0], meridian: 249.978, meridianPerDay: 541.1397757,
    terms: [{ argument: [357.85, 52.316 / 36525], rightAscension: 0.7, declination: -0.51, meridian: -0.48 }],
  },
  // IAU WGCCRE, from `pck00011.tpc` of NAIF.
  phobos: {
    poleRightAscension: [317.67071657, -0.10844326], poleDeclination: [52.88627266, -0.06134706], meridian: 35.1877444, meridianPerDay: 1128.84475928, meridianPerDaySquared: 9.536e-09,
    terms: [
      { argument: [190.72646643, 0.4357866718], rightAscension: -1.78428399, declination: -1.07516537, meridian: 1.42421769 },
      { argument: [21.4689247, 0.8715750675], rightAscension: 0.02212824, declination: 0.00668626, meridian: -0.02273783 },
      { argument: [189.6327156, 1128.4095327639], meridian: -1.143 },
    ],
  },
  deimos: {
    poleRightAscension: [316.65705808, -0.10518014], poleDeclination: [53.50992033, -0.05979094], meridian: 79.39932954, meridianPerDay: 285.16188899,
    terms: [
      { argument: [121.46893664, 0.0180760584], rightAscension: 3.09217726, declination: 1.83936004, meridian: -2.73954829 },
      { argument: [231.05028581, 0.0180969537], rightAscension: 0.22980637, declination: 0.1432532, meridian: -0.39968606 },
      { argument: [251.37314025, 0.0361533594], rightAscension: 0.06418655, declination: 0.01911409, meridian: -0.06563259 },
      { argument: [217.98635955, 1.0480482205], rightAscension: 0.02533537, declination: -0.0148259, meridian: -0.0291294 },
    ],
  },
  io: {
    poleRightAscension: [268.05, -0.009], poleDeclination: [64.5, 0.003], meridian: 200.39, meridianPerDay: 203.4889538,
    terms: [
      { argument: [283.9, 0.1328049281], rightAscension: 0.094, declination: 0.04, meridian: -0.085 },
      { argument: [355.8, 0.0326160164], rightAscension: 0.024, declination: 0.011, meridian: -0.022 },
    ],
  },
  europa: {
    poleRightAscension: [268.08, -0.009], poleDeclination: [64.51, 0.003], meridian: 36.022, meridianPerDay: 101.3747235,
    terms: [
      { argument: [355.8, 0.0326160164], rightAscension: 1.086, declination: 0.468, meridian: -0.98 },
      { argument: [119.9, 0.0071759069], rightAscension: 0.06, declination: 0.026, meridian: -0.054 },
    ],
  },
  ganymede: {
    poleRightAscension: [268.2, -0.009], poleDeclination: [64.57, 0.003], meridian: 44.064, meridianPerDay: 50.3176081,
    terms: [
      { argument: [355.8, 0.0326160164], rightAscension: -0.037, declination: -0.016, meridian: 0.033 },
      { argument: [119.9, 0.0071759069], rightAscension: 0.431, declination: 0.186, meridian: -0.389 },
      { argument: [229.8, 0.0017604381], rightAscension: 0.091, declination: 0.039, meridian: -0.082 },
    ],
  },
  callisto: {
    poleRightAscension: [268.72, -0.009], poleDeclination: [64.83, 0.003], meridian: 259.51, meridianPerDay: 21.5710715,
    terms: [
      { argument: [119.9, 0.0071759069], rightAscension: -0.068, declination: -0.029, meridian: 0.061 },
      { argument: [229.8, 0.0017604381], rightAscension: 0.59, declination: 0.254, meridian: -0.533 },
    ],
  },
  mimas: {
    poleRightAscension: [40.66, -0.036], poleDeclination: [83.52, -0.004], meridian: 333.46, meridianPerDay: 381.994555,
    terms: [
      { argument: [177.4, -0.9994661191], rightAscension: 13.56, declination: -1.53, meridian: -13.48 },
      { argument: [316.45, 0.0138590007], meridian: -44.85 },
    ],
  },
  enceladus: { poleRightAscension: [40.66, -0.036], poleDeclination: [83.52, -0.004], meridian: 6.32, meridianPerDay: 262.7318996 },
  tethys: {
    poleRightAscension: [40.66, -0.036], poleDeclination: [83.52, -0.004], meridian: 8.95, meridianPerDay: 190.6979085,
    terms: [
      { argument: [300, -0.19783436], rightAscension: 9.66, declination: -1.09, meridian: -9.6 },
      { argument: [316.45, 0.0138590007], meridian: 2.23 },
    ],
  },
  dione: { poleRightAscension: [40.66, -0.036], poleDeclination: [83.52, -0.004], meridian: 357.6, meridianPerDay: 131.5349316 },
  rhea: {
    poleRightAscension: [40.38, -0.036], poleDeclination: [83.55, -0.004], meridian: 235.16, meridianPerDay: 79.6900478,
    terms: [
      { argument: [345.2, -0.0278247775], rightAscension: 3.1, declination: -0.35, meridian: -3.08 },
    ],
  },
  titan: { poleRightAscension: [39.4827, 0], poleDeclination: [83.4279, 0], meridian: 186.5855, meridianPerDay: 22.5769768 },
  iapetus: { poleRightAscension: [318.16, -3.949], poleDeclination: [75.03, -1.143], meridian: 355.2, meridianPerDay: 4.5379572 },
  miranda: {
    poleRightAscension: [257.43, 0], poleDeclination: [-15.08, 0], meridian: 30.7, meridianPerDay: -254.6906892,
    terms: [
      { argument: [102.23, -0.0554201232], rightAscension: 4.41, declination: 4.25, meridian: 1.15 },
      { argument: [316.41, 0.0784109514], meridian: -1.27 },
      { argument: [204.46, -0.1108402464], rightAscension: -0.04, declination: -0.02, meridian: -0.09 },
      { argument: [272.82, 0.1568219028], meridian: 0.15 },
    ],
  },
  ariel: {
    poleRightAscension: [257.43, 0], poleDeclination: [-15.1, 0], meridian: 156.22, meridianPerDay: -142.8356681,
    terms: [
      { argument: [316.41, 0.0784109514], meridian: 0.05 },
      { argument: [304.01, -0.0014220397], rightAscension: 0.29, declination: 0.28, meridian: 0.08 },
    ],
  },
  umbriel: {
    poleRightAscension: [257.43, 0], poleDeclination: [-15.1, 0], meridian: 108.05, meridianPerDay: -86.8688923,
    terms: [
      { argument: [316.41, 0.0784109514], meridian: -0.09 },
      { argument: [308.71, -0.0025508556], rightAscension: 0.21, declination: 0.2, meridian: 0.06 },
    ],
  },
  titania: {
    poleRightAscension: [257.43, 0], poleDeclination: [-15.1, 0], meridian: 77.74, meridianPerDay: -41.3514316,
    terms: [
      { argument: [340.82, -0.0020621492], rightAscension: 0.29, declination: 0.28, meridian: 0.08 },
    ],
  },
  oberon: {
    poleRightAscension: [257.43, 0], poleDeclination: [-15.1, 0], meridian: 6.77, meridianPerDay: -26.7394932,
    terms: [
      { argument: [259.14, -0.0138209446], rightAscension: 0.16, declination: 0.16, meridian: 0.04 },
    ],
  },
  triton: {
    poleRightAscension: [299.36, 0], poleDeclination: [41.17, 0], meridian: 296.53, meridianPerDay: -61.2572637,
    terms: [
      { argument: [177.85, 0.001432334], rightAscension: -32.35, declination: 22.55, meridian: 22.25 },
      { argument: [355.7, 0.002864668], rightAscension: -6.28, declination: 2.1, meridian: 6.73 },
      { argument: [173.55, 0.0042970021], rightAscension: -2.08, declination: 0.55, meridian: 2.05 },
      { argument: [351.4, 0.0057293361], rightAscension: -0.74, declination: 0.16, meridian: 0.74 },
      { argument: [169.25, 0.0071616701], rightAscension: -0.28, declination: 0.05, meridian: 0.28 },
      { argument: [347.1, 0.0085940041], rightAscension: -0.11, declination: 0.02, meridian: 0.11 },
      { argument: [164.95, 0.0100263381], rightAscension: -0.07, declination: 0.01, meridian: 0.05 },
      { argument: [342.8, 0.0114586721], rightAscension: -0.02, meridian: 0.02 },
    ],
  },
  pluto: { poleRightAscension: [132.993, 0], poleDeclination: [-6.163, 0], meridian: 302.695, meridianPerDay: 56.3625225 },
  charon: { poleRightAscension: [132.993, 0], poleDeclination: [-6.163, 0], meridian: 122.695, meridianPerDay: 56.3625225 },
};
