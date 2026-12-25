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
