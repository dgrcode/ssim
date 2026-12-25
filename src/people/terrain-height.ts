import type { Site } from '../core/sites';

/** The height field of the ground around a site, in the site frame: x is east and z is south. */
export interface Terrain {
  /** Planet radius in m. */
  radius: number;
  flatRadius: number;
  /** Radius in m of the visible ground around the player. */
  extent: number;
  /** Height of the ground above the mean radius. */
  relief(x: number, z: number): number;
  /** The part of a height that the curve of the body takes at a horizontal distance from the point where the ground is level. */
  curve(dx: number, dz: number): number;
}

/** A position on the map of a site: `x` is in m to the east, and `z` is in m to the south. */
export interface Place {
  x: number;
  z: number;
}

/** The ground moves with the player in steps of this length in m. It is a multiple of the cells of the Moon maps and of `MICRO_WIDTH`. */
export const GROUND_STEP = 288;

/** The center of the ground for a player at (`x`, `z`). The present center stays while the player is near it. */
export function nextCenter(center: Place, x: number, z: number, step = GROUND_STEP): Place {
  if (Math.max(Math.abs(x - center.x), Math.abs(z - center.z)) <= step * 0.75) return center;
  return { x: Math.round(x / step) * step, z: Math.round(z / step) * step };
}

export const EXTENT = 9000;
export const SEA_LEVEL = -0.25;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise from 0 to 1. */
export function noise(x: number, y: number, seed = 1): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** The east coordinate of the Earth coastline. */
export function coastline(z: number, flatRadius: number): number {
  return flatRadius + 140 + (noise(z / 420, 0.5, 7) - 0.5) * 170 + (noise(z / 90, 3.5, 8) - 0.5) * 30;
}

/** The height of the Earth ground above the mean radius. It is negative in the sea. */
export function earthRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const natural = smooth(flat, flat + 500, d);
  const shore = coastline(z, flat) - x;
  if (shore < 0) return -Math.min(9, -shore * 0.035);
  const dunes = Math.max(0, noise(x / 70, z / 140, 11) - 0.35) * 5 * Math.exp(-(((shore - 90) / 60) ** 2));
  const hills = (noise(x / 620, z / 620, 12) * 14 + noise(x / 170, z / 170, 13) * 4) * smooth(100, 900, shore);
  return natural * (dunes + hills);
}

/** `shape` gives the height above the mean radius. */
export function createTerrain(site: Site, radius: number, shape: (x: number, z: number, flatRadius: number) => number = earthRelief, extent = EXTENT): Terrain {
  return {
    radius,
    flatRadius: site.flatRadius,
    extent,
    relief: (x, z) => shape(x, z, site.flatRadius),
    curve(dx, dz) {
      const d2 = dx * dx + dz * dz;
      return d2 / (radius + Math.sqrt(Math.max(0, radius * radius - d2)));
    },
  };
}
