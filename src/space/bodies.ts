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
    id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', radius: 6.0518e6, mu: 3.24859e14, hasSolidSurface: true, surfaceTemperature: 737,
    atmosphere: {
      surfacePressure: 9.2e6, surfaceDensity: 65, scaleHeight: 15900, top: 140000, hazard: 'corrosive',
      composition: [{ gas: 'CO2', fraction: 0.965 }, { gas: 'N2', fraction: 0.035 }],
      temperatureLimits: [350, 500, 700],
      // The Venus International Reference Atmosphere at low latitudes, with rounded values.
      profile: [
        [0, 9.2e6, 65, 737], [10e3, 4.74e6, 37.9, 658], [20e3, 2.25e6, 20.4, 580], [30e3, 9.85e5, 10.1, 496], [40e3, 3.5e5, 4.4, 416],
        [50e3, 1.07e5, 1.59, 350], [60e3, 2.37e4, 0.47, 263], [70e3, 3.7e3, 0.084, 230], [80e3, 4.7e2, 0.012, 197],
        [90e3, 37, 1.15e-3, 169], [100e3, 2.7, 8e-5, 175], [140e3, 1e-4, 3e-9, 170],
      ],
    },
  },
  moon: { id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1.7374e6, mu: 4.9028e12, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 250 },
  mercury: { id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', radius: 2.4397e6, mu: 2.2032e13, hasSolidSurface: true, atmosphere: null, surfaceTemperature: 440 },
  mars: {
    id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', radius: 3.3895e6, mu: 4.282837e13, hasSolidSurface: true, surfaceTemperature: 210,
    atmosphere: {
      surfacePressure: 610, surfaceDensity: 0.015, scaleHeight: 11100, top: 125000, hazard: 'unbreathable',
      composition: [{ gas: 'CO2', fraction: 0.95 }, { gas: 'N2', fraction: 0.028 }, { gas: 'Ar', fraction: 0.02 }],
    },
  },
};
