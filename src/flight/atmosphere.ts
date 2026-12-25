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

/** The daily cycle of the air near the ground, for a body with a thin atmosphere. */
export interface ThinAirDay {
  /** The local solar time in hours and the temperature in K at the ground. The times increase from 0 to 24. */
  hours: readonly (readonly [number, number])[];
  /** The altitude in m at which the difference from the mean air temperature decreases to 37%. */
  depth: number;
}

/** A body without an entry has the same air temperature at all times of the day. See `docs/architecture.md`. */
export const THIN_AIR_DAY: Partial<Record<BodyId, ThinAirDay>> = {
  mars: {
    hours: [
      [0, 200], [2, 196], [4, 193], [5, 193], [6, 197], [8, 226], [10, 250], [12, 264], [13, 269], [14, 267], [16, 253], [18, 230],
      [20, 213], [22, 205], [24, 200],
    ],
    depth: 2000,
  },
};

/** The air temperature in K at the local solar time `hour`. `air` is the sample at `altitude` m. */
export function thinAirTemperature(body: BodyData, air: AirSample, altitude: number, hour: number): number {
  const day = THIN_AIR_DAY[body.id];
  if (!day) return air.temperature;
  let i = 1;
  while (i < day.hours.length - 1 && hour > day.hours[i]![0]) i++;
  const [h0, t0] = day.hours[i - 1]!;
  const [h1, t1] = day.hours[i]!;
  const ground = t0 + ((t1 - t0) * (hour - h0)) / (h1 - h0);
  return air.temperature + (ground - body.surfaceTemperature) * Math.exp(-Math.max(0, altitude) / day.depth);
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
  // From Voyager, Galileo, Cassini, and New Horizons results. See `docs/architecture.md`.
  pluto: { noon: 1.1, sunset: 40, sunrise: 37 },
  phobos: { noon: 1.2, sunset: 200, sunrise: 160 },
  deimos: { noon: 1.2, sunset: 200, sunrise: 160 },
  io: { noon: 1.07, sunset: 105, sunrise: 90 },
  europa: { noon: 1.05, sunset: 100, sunrise: 86 },
  ganymede: { noon: 1.25, sunset: 105, sunrise: 80 },
  callisto: { noon: 1.35, sunset: 105, sunrise: 80 },
  mimas: { noon: 1.0, sunset: 65, sunrise: 45 },
  enceladus: { noon: 0.88, sunset: 55, sunrise: 40 },
  tethys: { noon: 1.0, sunset: 68, sunrise: 50 },
  dione: { noon: 1.05, sunset: 70, sunrise: 52 },
  rhea: { noon: 1.1, sunset: 70, sunrise: 52 },
  iapetus: { noon: 1.4, sunset: 85, sunrise: 55 },
  miranda: { noon: 1.35, sunset: 55, sunrise: 40 },
  ariel: { noon: 1.3, sunset: 55, sunrise: 40 },
  umbriel: { noon: 1.35, sunset: 58, sunrise: 42 },
  titania: { noon: 1.38, sunset: 60, sunrise: 42 },
  oberon: { noon: 1.32, sunset: 58, sunrise: 42 },
  triton: { noon: 0.74, sunset: 38, sunrise: 38 },
  charon: { noon: 1.15, sunset: 42, sunrise: 35 },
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
  limits: readonly [number, number, number] = air?.temperatureLimits ?? LIMITS.temperature,
): EnvironmentReading['alerts'] {
  const hazard = air && density > 0.01 ? air.hazard : 'breathable';
  return {
    pressure: level(pressure, LIMITS.pressure),
    temperature: level(temperature, limits),
    aerodynamic: level(dynamicPressure(density, speed), LIMITS.dynamicPressure),
    atmosphere: hazard === 'breathable' ? 'normal' : hazard === 'corrosive' ? 'critical' : 'warning',
  };
}
