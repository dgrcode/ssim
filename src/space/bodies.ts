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
