import type { BodyData, BodyId } from '../core/types';

export const BODIES: Record<BodyId, BodyData> = {
  sun: { id: 'sun', name: 'Sun', kind: 'star', parent: null, radius: 6.957e8, mu: 1.32712440018e20, hasSolidSurface: false, atmosphere: null, surfaceTemperature: 5772 },
  earth: {
    id: 'earth', name: 'Earth', kind: 'planet', parent: 'sun', radius: 6.371e6, mu: 3.986004418e14, hasSolidSurface: true, surfaceTemperature: 288,
    atmosphere: {
      surfacePressure: 101325, surfaceDensity: 1.225, scaleHeight: 8500, top: 140000, hazard: 'breathable',
      composition: [{ gas: 'N2', fraction: 0.78 }, { gas: 'O2', fraction: 0.21 }, { gas: 'Ar', fraction: 0.009 }],
    },
  },
  venus: {
    id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', radius: 6.0518e6, mu: 3.24858592e14, hasSolidSurface: true, surfaceTemperature: 737,
    atmosphere: {
      surfacePressure: 9.21e6, surfaceDensity: 64.8, scaleHeight: 15900, top: 140000, hazard: 'corrosive',
      composition: [{ gas: 'CO2', fraction: 0.965 }, { gas: 'N2', fraction: 0.035 }],
      temperatureLimits: [350, 500, 700],
      // The Venus International Reference Atmosphere. See `docs/architecture.md`.
      profile: [
        [0, 9.21e6, 64.8, 735.3], [10e3, 4.74e6, 37.7, 658.2], [20e3, 2.25e6, 20.4, 580.7], [30e3, 9.85e5, 10.2, 496.9],
        [40e3, 3.5e5, 4.4, 417.6], [50e3, 1.066e5, 1.59, 350.5], [60e3, 2.36e4, 0.469, 262.8], [70e3, 3.69e3, 0.0839, 229.8],
        [80e3, 4.5e2, 0.0119, 197.1], [90e3, 37.3, 1.15e-3, 169.4], [100e3, 2.66, 7.99e-5, 173.9], [140e3, 1e-4, 1.39e-9, 176.2],
      ],
    },
  },
  moon: { id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1.7374e6, mu: 4.9028e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 250 },
  mercury: { id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', radius: 2.4394e6, mu: 2.2031868551e13, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 440, temperatureLimits: [520, 600, 1900] },
  mars: {
    id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', radius: 3.3895e6, mu: 4.282837e13, hasSolidSurface: true, surfaceTemperature: 210,
    atmosphere: {
      surfacePressure: 610, surfaceDensity: 0.015, scaleHeight: 11100, top: 125000, hazard: 'unbreathable',
      composition: [{ gas: 'CO2', fraction: 0.95 }, { gas: 'N2', fraction: 0.028 }, { gas: 'Ar', fraction: 0.02 }],
    },
  },
  // GM and mean radius from https://ssd.jpl.nasa.gov/sats/phys_par/ and, for Pluto, from JPL Horizons.
  pluto: { id: 'pluto', name: 'Pluto', kind: 'planet', parent: 'sun', radius: 1.1883e6, mu: 8.696e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 44 },
  phobos: { id: 'phobos', name: 'Phobos', kind: 'moon', parent: 'mars', radius: 1.108e4, mu: 7.087e5, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 233 },
  deimos: { id: 'deimos', name: 'Deimos', kind: 'moon', parent: 'mars', radius: 6.2e3, mu: 9.62e4, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 233 },
  io: { id: 'io', name: 'Io', kind: 'moon', parent: 'jupiter', radius: 1.82149e6, mu: 5.95991547e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 110 },
  europa: { id: 'europa', name: 'Europa', kind: 'moon', parent: 'jupiter', radius: 1.5608e6, mu: 3.2027121e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 102 },
  ganymede: { id: 'ganymede', name: 'Ganymede', kind: 'moon', parent: 'jupiter', radius: 2.6312e6, mu: 9.88783275e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 110 },
  callisto: { id: 'callisto', name: 'Callisto', kind: 'moon', parent: 'jupiter', radius: 2.4103e6, mu: 7.1792834e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 134 },
  mimas: { id: 'mimas', name: 'Mimas', kind: 'moon', parent: 'saturn', radius: 1.982e5, mu: 2.50349e9, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 64 },
  enceladus: { id: 'enceladus', name: 'Enceladus', kind: 'moon', parent: 'saturn', radius: 2.521e5, mu: 7.21037e9, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 75 },
  tethys: { id: 'tethys', name: 'Tethys', kind: 'moon', parent: 'saturn', radius: 5.311e5, mu: 4.121353e10, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 86 },
  dione: { id: 'dione', name: 'Dione', kind: 'moon', parent: 'saturn', radius: 5.614e5, mu: 7.311607e10, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 87 },
  rhea: { id: 'rhea', name: 'Rhea', kind: 'moon', parent: 'saturn', radius: 7.635e5, mu: 1.5394175e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 76 },
  iapetus: { id: 'iapetus', name: 'Iapetus', kind: 'moon', parent: 'saturn', radius: 7.343e5, mu: 1.2051511e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 110 },
  miranda: { id: 'miranda', name: 'Miranda', kind: 'moon', parent: 'uranus', radius: 2.358e5, mu: 4.3e9, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 60 },
  ariel: { id: 'ariel', name: 'Ariel', kind: 'moon', parent: 'uranus', radius: 5.789e5, mu: 8.35e10, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 60 },
  umbriel: { id: 'umbriel', name: 'Umbriel', kind: 'moon', parent: 'uranus', radius: 5.847e5, mu: 8.51e10, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 61 },
  titania: { id: 'titania', name: 'Titania', kind: 'moon', parent: 'uranus', radius: 7.889e5, mu: 2.269e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 60 },
  oberon: { id: 'oberon', name: 'Oberon', kind: 'moon', parent: 'uranus', radius: 7.614e5, mu: 2.053e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 61 },
  triton: { id: 'triton', name: 'Triton', kind: 'moon', parent: 'neptune', radius: 1.3526e6, mu: 1.42849546e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 38 },
  charon: { id: 'charon', name: 'Charon', kind: 'moon', parent: 'pluto', radius: 6.06e5, mu: 1.061e11, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 53 },
  titan: {
    id: 'titan', name: 'Titan', kind: 'moon', parent: 'saturn', radius: 2.57476e6, mu: 8.9781371e12, hasSolidSurface: true, surfaceTemperature: 93,
    atmosphere: {
      surfacePressure: 1.49e5, surfaceDensity: 5.27, scaleHeight: 20000, top: 900e3, hazard: 'unbreathable',
      composition: [{ gas: 'N2', fraction: 0.977 }, { gas: 'CH4', fraction: 0.023 }],
      // Table 6.1.1 of Justus and Braun. See `docs/architecture.md`. The pressure is from the gas law with 27.32 g/mol.
      profile: [
        [0, 1.49e5, 5.27, 92.9], [10e3, 8.79e4, 3.467, 83.3], [20e3, 4.99e4, 2.144, 76.4], [30e3, 2.71e4, 1.233, 72.2], [40e3, 1.44e4, 0.673, 70.5],
        [50e3, 7.74e3, 0.3575, 71.2], [60e3, 4.26e3, 0.1825, 76.6], [70e3, 2.6e3, 0.0826, 103.5], [80e3, 1.79e3, 0.0479, 122.9], [100e3, 951, 0.0222, 140.8],
        [150e3, 243, 5.02e-3, 159.2], [200e3, 73.9, 1.4e-3, 173.8], [300e3, 9.25, 1.67e-4, 181.7], [400e3, 1.35, 2.44e-5, 181.7], [500e3, 0.233, 4.41e-6, 174],
        [700e3, 5.3e-3, 1.17e-7, 148.6], [900e3, 1.54e-4, 3.4e-9, 148.6],
      ],
    },
  },
  /** The reference level of each giant planet is at a pressure of 1 bar. */
  jupiter: {
    id: 'jupiter', name: 'Jupiter', kind: 'planet', parent: 'sun', radius: 6.9911e7, mu: 1.266865319e17, hasSolidSurface: false, surfaceTemperature: 165,
    atmosphere: {
      surfacePressure: 1e5, surfaceDensity: 0.16, scaleHeight: 27000, top: 600000, hazard: 'unbreathable',
      composition: [{ gas: 'H2', fraction: 0.898 }, { gas: 'He', fraction: 0.102 }, { gas: 'CH4', fraction: 0.003 }],
    },
  },
  saturn: {
    id: 'saturn', name: 'Saturn', kind: 'planet', parent: 'sun', radius: 5.8232e7, mu: 3.7931206234e16, hasSolidSurface: false, surfaceTemperature: 134,
    atmosphere: {
      surfacePressure: 1e5, surfaceDensity: 0.19, scaleHeight: 59500, top: 1200000, hazard: 'unbreathable',
      composition: [{ gas: 'H2', fraction: 0.963 }, { gas: 'He', fraction: 0.0325 }, { gas: 'CH4', fraction: 0.0045 }],
    },
  },
  uranus: {
    id: 'uranus', name: 'Uranus', kind: 'planet', parent: 'sun', radius: 2.5362e7, mu: 5.7939506103e15, hasSolidSurface: false, surfaceTemperature: 76,
    atmosphere: {
      surfacePressure: 1e5, surfaceDensity: 0.42, scaleHeight: 27700, top: 600000, hazard: 'unbreathable',
      composition: [{ gas: 'H2', fraction: 0.825 }, { gas: 'He', fraction: 0.152 }, { gas: 'CH4', fraction: 0.023 }],
    },
  },
  neptune: {
    id: 'neptune', name: 'Neptune', kind: 'planet', parent: 'sun', radius: 2.4624e7, mu: 6.83509997e15, hasSolidSurface: false, surfaceTemperature: 72,
    atmosphere: {
      surfacePressure: 1e5, surfaceDensity: 0.45, scaleHeight: 19700, top: 500000, hazard: 'unbreathable',
      composition: [{ gas: 'H2', fraction: 0.8 }, { gas: 'He', fraction: 0.19 }, { gas: 'CH4', fraction: 0.015 }],
    },
  },
};
