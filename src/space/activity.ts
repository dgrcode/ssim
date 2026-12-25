/** The active places of the moons: where they are and how large they are. `docs/architecture.md` has the sources. */
import { Vector3 } from 'three';
import { directionFromLatLon } from '../core/sites';

/** A place on a body. Longitudes are positive to the east. */
export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

/** A volcanic plume of Io. Its grains fly on ballistic paths, so the canopy is a paraboloid. */
export interface Plume extends Place {
  /** The height of the top above the ground in km. */
  height: number;
}

export const IO_PLUMES: readonly Plume[] = [
  { name: 'Loki', latitude: 17, longitude: 55, height: 150 },
  { name: 'Pele', latitude: -18.7, longitude: 104.7, height: 300 },
  { name: 'Prometheus', latitude: -1.5, longitude: -153, height: 85 },
  { name: 'Amirani', latitude: 24, longitude: -115, height: 95 },
];

/** A place with hot lava that glows. */
export interface HotSpot extends Place {
  /** The radius in km. */
  radius: number;
  /** The radiance of the glow, in the units of the scene. */
  glow: number;
  /** True for a lava lake with a cool crust: only its edge glows. */
  lake?: boolean;
}

export const IO_HOT_SPOTS: readonly HotSpot[] = [
  { name: 'Loki', latitude: 13, longitude: 51, radius: 100, glow: 0.9, lake: true },
  { name: 'Pele', latitude: -18.7, longitude: 104.7, radius: 18, glow: 2.6 },
  { name: 'Prometheus', latitude: -1.5, longitude: -153, radius: 22, glow: 1.6 },
  { name: 'Amirani', latitude: 24, longitude: -115, radius: 30, glow: 1.4 },
  { name: 'Pillan', latitude: -12, longitude: 117, radius: 20, glow: 1.5 },
  { name: 'Marduk', latitude: -28, longitude: 150, radius: 18, glow: 1.0 },
  { name: 'Masubi', latitude: -44, longitude: -55, radius: 16, glow: 0.9 },
  { name: 'Tvashtar', latitude: 62, longitude: -123, radius: 28, glow: 1.3 },
];

export const directionOf = ({ latitude, longitude }: Place, out = new Vector3()) => directionFromLatLon(latitude, longitude, out);

/** The distance from the vent in km at which the grains of a plume with the height `height` come down. */
export const plumeReach = (height: number) => 2 * height;

/**
 * The elevation in radians of a point `height` above a place, as seen from the ground of a sphere with the radius `radius`.
 * `angle` is the angle between the two places at the center of the sphere. A negative result is below the horizon.
 */
export function elevationOf(radius: number, angle: number, height: number): number {
  return Math.atan2((radius + height) * Math.cos(angle) - radius, (radius + height) * Math.sin(angle));
}

/**
 * The largest angle in radians, at the center of the body, between the camera and the base of a cloud at which a part of the cloud is above the horizon.
 * `top` gives the highest point of the cloud in km at a distance along the ground from the base, up to `reach`.
 */
export function cloudHorizon(radius: number, cameraDistance: number, reach: number, top: (away: number) => number): number {
  let angle = 0;
  for (let i = 0; i <= 8; i++) {
    const away = (reach * i) / 8;
    angle = Math.max(angle, away / radius + Math.acos(radius / (radius + Math.max(top(away), 0))));
  }
  return angle + Math.acos(Math.min(radius / cameraDistance, 1));
}

/** The highest point in km of a plume of the height `height` at `away` km from its vent. */
export const plumeTop = (height: number, away: number) => height - (away * away) / (4 * height) + height * 0.18;

/**
 * The four "tiger stripes" at the south pole of Enceladus: parallel cracks from which jets of ice come.
 * Lengths are in km on the plane that touches the south pole.
 */
export const TIGER_STRIPES = {
  /** The longitude in degrees to which the stripes point from the pole. */
  heading: 145,
  spacing: 35,
  count: 4,
  halfLength: 70,
  /** The height in km at which the faint part of the plume ends. */
  top: 480,
};

/** Methane rain near the ground of Titan. The drops are large and fall slowly. */
export const TITAN_RAIN = {
  /** The speed of a drop in m/s (Lorenz 1993). */
  speed: 1.6,
  /** The diameter of a drop in m. */
  size: 0.0095,
  /** A shower can occur once in this time in game seconds, for `length` of it. It starts and ends slowly, in `ramp`. */
  period: 900,
  start: 420,
  length: 240,
  ramp: 45,
};

/** The strength of the rain of Titan at a game time, from 0 to 1. */
export function titanRain(time: number): number {
  const { period, start, length, ramp } = TITAN_RAIN;
  const at = (((time % period) + period) % period) - start;
  const t = Math.min(Math.max(Math.min(at, length - at) / ramp, 0), 1);
  return t * t * (3 - 2 * t);
}

/** A dark geyser of Triton: a column that the wind bends into a long cloud. */
export interface Geyser extends Place {
  /** The length in km of the cloud downwind. */
  tail: number;
}

/** The two plumes that Voyager 2 saw (Soderblom et al. 1990). The wind blows to the west. */
export const TRITON_GEYSERS: readonly Geyser[] = [
  { name: 'Hili', latitude: -57, longitude: 28, tail: 110 },
  { name: 'Mahilani', latitude: -50, longitude: 2, tail: 150 },
];

/** The height in km of the columns, and the half width in km of a column. */
export const GEYSER = { height: 8, radius: 0.8 };
