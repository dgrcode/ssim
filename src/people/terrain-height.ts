import type { Site } from '../core/sites';

/** The height field of the ground around a site, in the site frame: x is east and z is south. */
export interface Terrain {
  /** Planet radius in m. */
  radius: number;
  flatRadius: number;
  /** Radius in m of the terrain patch. */
  extent: number;
  /** Height of the ground above the mean radius. */
  relief(x: number, z: number): number;
  /** Height of the ground above the plane that touches the site, with the curve of the body. */
  height(x: number, z: number): number;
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

function earthRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const natural = smooth(flat, flat + 500, d);
  const shore = coastline(z, flat) - x;
  if (shore < 0) return -Math.min(9, -shore * 0.035);
  const dunes = Math.max(0, noise(x / 70, z / 140, 11) - 0.35) * 5 * Math.exp(-(((shore - 90) / 60) ** 2));
  const hills = (noise(x / 620, z / 620, 12) * 14 + noise(x / 170, z / 170, 13) * 4) * smooth(100, 900, shore);
  return natural * (dunes + hills);
}

/** `shape` gives the height above the mean radius. */
export function createTerrain(site: Site, radius: number, shape: (x: number, z: number, flatRadius: number) => number = earthRelief): Terrain {
  const relief = (x: number, z: number) => shape(x, z, site.flatRadius) * (1 - smooth(EXTENT * 0.75, EXTENT * 0.98, Math.hypot(x, z)));
  return {
    radius,
    flatRadius: site.flatRadius,
    extent: EXTENT,
    relief,
    height(x, z) {
      const d2 = x * x + z * z;
      return relief(x, z) - d2 / (radius + Math.sqrt(Math.max(0, radius * radius - d2)));
    },
  };
}
