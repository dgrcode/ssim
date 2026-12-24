import type { AlertLevel, AtmosphereData, AtmosphereLevel, BodyData, BodyId, EnvironmentReading } from '../core/types';

const STEFAN_BOLTZMANN = 5.670374e-8;

/** Temperature relative to the surface, at altitudes in scale heights. The shape follows the atmosphere of Earth. */
const PROFILE: readonly (readonly [number, number])[] = [[0, 1], [1.3, 0.75], [2.4, 0.76], [5.6, 0.94], [10, 0.65]];

export interface AirSample {
  /** Pa. */
  pressure: number;
  /** kg/m³. */
  density: number;
  /** K, without the effect of speed. */
  temperature: number;
}

/** The exponential atmosphere. A negative altitude is below the reference level of a body without a solid surface. */
export function sampleAtmosphere(body: BodyData, altitude: number): AirSample | null {
  const air = body.atmosphere;
  if (!air || altitude >= air.top) return null;
  if (air.profile) return sampleProfile(air.profile, altitude);
  const x = altitude / air.scaleHeight;
  const factor = Math.exp(-x);
  return {
    pressure: air.surfacePressure * factor,
    density: air.surfaceDensity * factor,
    temperature: body.surfaceTemperature * temperatureRatio(x),
  };
}

/** Pressure and density change exponentially between two levels. */
function sampleProfile(levels: readonly AtmosphereLevel[], altitude: number): AirSample {
  let i = 1;
  while (i < levels.length - 1 && altitude > levels[i]![0]) i++;
  const [h0, p0, d0, t0] = levels[i - 1]!;
  const [h1, p1, d1, t1] = levels[i]!;
  const x = Math.min(Math.max((altitude - h0) / (h1 - h0), 0), 1);
  return { pressure: p0 * (p1 / p0) ** x, density: d0 * (d1 / d0) ** x, temperature: t0 + (t1 - t0) * x };
}

function temperatureRatio(x: number): number {
  if (x < 0) return Math.exp(-0.28 * x);
  for (let i = 1; i < PROFILE.length; i++) {
    const [x1, r1] = PROFILE[i]!;
    const [x0, r0] = PROFILE[i - 1]!;
    if (x <= x1) return r0 + ((r1 - r0) * (x - x0)) / (x1 - x0);
  }
  return PROFILE[PROFILE.length - 1]![1];
}

export function dynamicPressure(density: number, speed: number): number {
  return 0.5 * density * speed * speed;
}

/** The radiative equilibrium temperature of the heat shield in K, from the Sutton-Graves heat flux. */
export function heatingTemperature(density: number, speed: number): number {
  const flux = 1.74e-4 * Math.sqrt(density / 4.5) * speed ** 3;
  return (flux / (0.85 * STEFAN_BOLTZMANN)) ** 0.25;
}

/** The ground temperatures of a body without air, at its equator. */
export interface AirlessGround {
  /** The temperature at noon, relative to the value of `sunlightTemperature`. */
  noon: number;
  /** The temperatures in K at sunset and at sunrise. */
  sunset: number;
  sunrise: number;
}

const MOON_GROUND: AirlessGround = { noon: 1.4, sunset: 125, sunrise: 95 };

/** A body without an entry uses the values of the Moon. */
export const AIRLESS_GROUND: Partial<Record<BodyId, AirlessGround>> = {
  mercury: { noon: 1.57, sunset: 130, sunrise: 95 },
};

/** The heat in the shadow of a hill, relative to the heat in the sunlight. */
const SHADE_HEAT = 0.04;

/**
 * The temperature in K of the ground of a body without air. `sunlight` is the value of `sunlightTemperature`.
 * `sunny` is the part of the sunlight that arrives, from 0 to 1. In a shadow, the bright ground around it still gives some heat.
 * `up` and `east` are the parts of the unit direction to the Sun along the vertical and the east.
 */
export function airlessGroundTemperature(sunlight: number, up: number, east: number, sunny = 1, ground = MOON_GROUND): number {
  const night = Math.min(1, Math.max(0, 0.5 + Math.atan2(east, -up) / Math.PI));
  const cooled = ground.sunrise + (ground.sunset - ground.sunrise) * (1 - night) ** 2;
  const noon = sunlight * ground.noon;
  return (noon ** 4 * Math.max(up, 0) * (SHADE_HEAT + (1 - SHADE_HEAT) * sunny) + cooled ** 4) ** 0.25;
}

/** The equilibrium temperature of an object in sunlight, at a distance from the center of the Sun. */
export function sunlightTemperature(distance: number, sunRadius = 6.957e8, sunTemperature = 5772): number {
  return sunTemperature * Math.sqrt(sunRadius / (2 * Math.max(distance, sunRadius)));
}

/**
 * The temperature in K of an object in space near a body. `sunny` is the part of the sunlight that arrives, from 0 to 1.
 * In the shadow, only the heat of the body stays. `glow` is the temperature in K that agrees with that heat.
 */
export function spaceTemperature(sunlight: number, sunny: number, glow: number, distance: number, radius: number): number {
  const share = (1 - Math.sqrt(1 - Math.min(radius / distance, 1) ** 2)) / 2;
  return (sunlight ** 4 * sunny + glow ** 4 * share * (1 - sunny)) ** 0.25;
}

/** The value at which each alert level starts: warning, critical, failure. */
export const LIMITS = {
  pressure: [2e5, 1e6, 5e6],
  temperature: [700, 1450, 1900],
  dynamicPressure: [25e3, 60e3, 150e3],
} as const;

const level = (value: number, limits: readonly [number, number, number]): AlertLevel =>
  value >= limits[2] ? 'failure' : value >= limits[1] ? 'critical' : value >= limits[0] ? 'warning' : 'normal';

export function alertsFor(
  air: AtmosphereData | null,
  pressure: number,
  density: number,
  temperature: number,
  speed: number,
): EnvironmentReading['alerts'] {
  const hazard = air && density > 0.01 ? air.hazard : 'breathable';
  return {
    pressure: level(pressure, LIMITS.pressure),
    temperature: level(temperature, air?.temperatureLimits ?? LIMITS.temperature),
    aerodynamic: level(dynamicPressure(density, speed), LIMITS.dynamicPressure),
    atmosphere: hazard === 'breathable' ? 'normal' : hazard === 'corrosive' ? 'critical' : 'warning',
  };
}
