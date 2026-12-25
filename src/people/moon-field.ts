import { buildRockTile } from './rock-shape';
import { hash2, type Place } from './terrain-height';

/** A square height map. Texel (i, j) is at x = center.x + (i - size / 2) * cell and z = center.z + (j - size / 2) * cell on the map of the site. */
export interface HeightLayer {
  center: Place;
  size: number;
  /** Distance in m between two texels. */
  cell: number;
  /** Height in m above the mean radius. It does not include the curve of the body. */
  heights: Float32Array<ArrayBuffer>;
}

/** A height map of the Moon. */
export interface Layer extends HeightLayer {
  /** The part of the light that the dust reflects. */
  albedo: Float32Array<ArrayBuffer>;
}

/** Radius in m of the visible ground around the player. */
export const MOON_EXTENT = 9000;
/** Width in m of the tile with small craters. The tile repeats. */
export const MICRO_WIDTH = 32;
/** Distance in m between the vertices of the finest mesh. The walking height uses the same points. */
export const FINE_STEP = 0.125;
/** Radius in m around the site center without small craters, because the pad is there. */
export const SMOOTH_RADIUS = 38;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Keeps a height above zero with a smooth floor. The Moon sphere is just below the mean radius, so it hides lower ground. */
const aboveZero = (h: number, soft: number) => (h > soft ? h : soft * Math.exp((h - soft) / soft));

const ORIGIN: Place = { x: 0, z: 0 };

/** Adds value noise from -0.5 to 0.5, times `amplitude`. `period` is the size of one noise cell in m. */
function addNoise(out: Float32Array, size: number, cell: number, period: number, amplitude: number, seed: number, wrap = 0, center = ORIGIN) {
  const at = (ix: number, iz: number) => hash2(wrap ? ((ix % wrap) + wrap) % wrap : ix, wrap ? ((iz % wrap) + wrap) % wrap : iz, seed) - 0.5;
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let j = 0; j < size; j++) {
    const z = (center.z + (j - size / 2) * cell) / period;
    const iz = Math.floor(z);
    const v = ease(z - iz);
    let last = NaN;
    let left = 0;
    let right = 0;
    for (let i = 0; i < size; i++) {
      const x = (center.x + (i - size / 2) * cell) / period;
      const ix = Math.floor(x);
      if (ix !== last) {
        left = at(ix, iz) * (1 - v) + at(ix, iz + 1) * v;
        right = at(ix + 1, iz) * (1 - v) + at(ix + 1, iz + 1) * v;
        last = ix;
      }
      out[j * size + i]! += (left + (right - left) * ease(x - ix)) * amplitude;
    }
  }
}

interface Crater {
  x: number;
  z: number;
  /** Radius of the rim in m. */
  r: number;
  /** From 0 (old and soft) to 1 (new and sharp). */
  fresh: number;
}

function stamp(out: Float32Array, size: number, cell: number, crater: Crater, wrap = false, albedo?: Float32Array) {
  const { x, z, r, fresh } = crater;
  const depth = r * (0.12 + 0.26 * fresh);
  const rim = r * (0.025 + 0.065 * fresh);
  const width = 0.42 - 0.16 * fresh;
  const reach = Math.ceil((r * 2) / cell);
  const ci = Math.round(x / cell + size / 2);
  const cj = Math.round(z / cell + size / 2);
  for (let j = cj - reach; j <= cj + reach; j++) {
    if (!wrap && (j < 0 || j >= size)) continue;
    const dz = (j - size / 2) * cell - z;
    for (let i = ci - reach; i <= ci + reach; i++) {
      if (!wrap && (i < 0 || i >= size)) continue;
      const dx = (i - size / 2) * cell - x;
      const d = Math.sqrt(dx * dx + dz * dz) / r;
      if (d >= 2) continue;
      const edge = d < 1.6 ? 1 : 1 - smooth(1.6, 2, d);
      const ring = Math.exp(-(((d - 1) / width) ** 2)) * edge;
      const n = wrap ? (((j % size) + size) % size) * size + (((i % size) + size) % size) : j * size + i;
      out[n]! += (d < 1 ? (d * d - 1) * depth : 0) + ring * rim;
      if (albedo) albedo[n]! += fresh * fresh * 0.022 * (d < 1 ? 1 : ring);
    }
  }
}

/** Puts craters of one size class in random places. `spacing` is the size in m of the square that has at most one of them. */
function addCraters(out: Float32Array, size: number, cell: number, center: Place, spacing: number, chance: number, seed: number, albedo?: Float32Array) {
  const half = Math.ceil((size * cell) / 2 / spacing) + 2;
  const ci = Math.round(center.x / spacing);
  const cj = Math.round(center.z / spacing);
  for (let j = cj - half; j <= cj + half; j++) {
    for (let i = ci - half; i <= ci + half; i++) {
      if (hash2(i, j, seed) > chance) continue;
      const r = spacing * (0.14 + 0.3 * hash2(i, j, seed + 3) ** 2);
      if (r < cell * 1.3) continue;
      stamp(out, size, cell, { x: (i + hash2(i, j, seed + 1)) * spacing - center.x, z: (j + hash2(i, j, seed + 2)) * spacing - center.z, r, fresh: hash2(i, j, seed + 4) ** 2 }, false, albedo);
    }
  }
}

export function buildLayer(size: number, cell: number, flat: number, center: Place): Layer {
  const count = size * size;
  const hills = new Float32Array(count).fill(45);
  const plain = new Float32Array(count).fill(3.2);
  const albedo = new Float32Array(count).fill(0.137);
  const far = new Float32Array(count).fill(80);

  addNoise(hills, size, cell, 900, 90, 21, 0, center);
  addNoise(hills, size, cell, 260, 18, 22, 0, center);
  addNoise(hills, size, cell, 75, 3.5, 24, 0, center);
  addNoise(far, size, cell, 1800, 160, 23, 0, center);
  addNoise(plain, size, cell, 60, 1.6, 25, 0, center);
  addNoise(plain, size, cell, 17, 0.35, 26, 0, center);
  for (const [spacing, chance, seed] of [[900, 0.5, 31], [260, 0.6, 41], [80, 0.55, 51]] as const) addCraters(hills, size, cell, center, spacing, chance, seed, albedo);
  for (const [spacing, chance, seed] of [[34, 0.55, 61], [14, 0.6, 71], [6, 0.55, 81]] as const) addCraters(plain, size, cell, center, spacing, chance, seed, albedo);
  addNoise(albedo, size, cell, 420, 0.05, 72, 0, center);
  addNoise(albedo, size, cell, 45, 0.02, 71, 0, center);
  addNoise(albedo, size, cell, 9, 0.01, 73, 0, center);

  const heights = new Float32Array(count);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const n = j * size + i;
      const d = Math.hypot(center.x + (i - size / 2) * cell, center.z + (j - size / 2) * cell);
      const near = smooth(110, 260, d);
      albedo[n] = Math.min(0.26, Math.max(0.07, albedo[n]!)) * (1 + 0.1 * smooth(900, 5500, d));
      if (near === 0) continue;
      const natural = smooth(flat, flat + 260, d);
      const mountains = natural > 0 ? natural * aboveZero(hills[n]! + smooth(1500, 4000, d) * far[n]!, 8) : 0;
      const local = plain[n]!;
      heights[n] = near * (natural > 0 ? mountains + aboveZero(local, 1.2) * (1 - natural) + local * natural * (mountains > 10 ? 1 : mountains / 10) : aboveZero(local, 1.2));
      if (heights[n]! < 0) heights[n] = 0;
    }
  }
  return { center, size, cell, heights, albedo };
}

/** A tile of `MICRO_WIDTH` with craters from 8 cm to 1.3 m and soft dust. */
function buildMicro(size: number): Float32Array<ArrayBuffer> {
  const cell = MICRO_WIDTH / size;
  const out = new Float32Array(size * size);
  for (const [period, amplitude, seed] of [[8, 0.09, 1], [4, 0.05, 2], [2, 0.03, 3], [1, 0.02, 4], [0.5, 0.012, 5], [0.25, 0.007, 6], [0.125, 0.006, 7]] as const) {
    addNoise(out, size, cell, period, amplitude, seed, MICRO_WIDTH / period);
  }
  const place = (count: number, low: number, high: number, seed: number, sharp: number) => {
    for (let n = 0; n < count; n++) {
      const r = low / (1 - hash2(n, 0, seed) * (1 - low / high));
      stamp(out, size, cell, { x: (hash2(n, 1, seed) - 0.5) * MICRO_WIDTH, z: (hash2(n, 2, seed) - 0.5) * MICRO_WIDTH, r, fresh: sharp * hash2(n, 3, seed) ** 2 }, true);
    }
  };
  place(26, 0.45, 1.3, 11, 0.8);
  place(90, 0.18, 0.45, 12, 0.7);
  place(280, 0.09, 0.18, 13, 0.5);
  let mean = 0;
  for (const h of out) mean += h / out.length;
  return out.map((h) => h - mean);
}

/** The height of a layer between its texels, at a map position. It clamps at the border. */
export function sampleLayer({ center, size, cell }: Omit<HeightLayer, 'heights'>, values: Float32Array, x: number, z: number): number {
  const u = Math.min(size - 1.001, Math.max(0, (x - center.x) / cell + size / 2));
  const v = Math.min(size - 1.001, Math.max(0, (z - center.z) / cell + size / 2));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const n = j * size + i;
  const top = values[n]! + (values[n + 1]! - values[n]!) * (u - i);
  const bottom = values[n + size]! + (values[n + size + 1]! - values[n + size]!) * (u - i);
  return top + (bottom - top) * (v - j);
}

/** The distance from the center, along the larger axis, at which the near layer changes to the far layer. */
export const NEAR_BLEND = [0.9, 0.97] as const;

/** The height maps of the Moon site. A worker can send them. */
export interface MoonMaps {
  near: Layer;
  far: Layer;
  micro: Float32Array<ArrayBuffer>;
  /** See `buildRockTile`. */
  rock: Uint8Array<ArrayBuffer>;
}

export const buildNear = (flatRadius: number, low: boolean, center: Place) => buildLayer(low ? 1024 : 2048, low ? 2 : 1, flatRadius, center);
export const buildFar = (flatRadius: number, low: boolean, center: Place) => buildLayer(low ? 1024 : 2048, low ? 18 : 9, flatRadius, center);

export function buildMoonMaps(flatRadius: number, low: boolean): MoonMaps {
  return {
    near: buildNear(flatRadius, low, ORIGIN),
    far: buildFar(flatRadius, low, ORIGIN),
    micro: buildMicro(low ? 512 : 1024),
    rock: buildRockTile(),
  };
}

/** The ground of the Moon site: the only source for the mesh, the walking height, the shadows, and the color. */
export class MoonField {
  /** The ground is level at the center of this layer. */
  near: Layer;
  far: Layer;
  readonly micro: Float32Array<ArrayBuffer>;
  readonly microSize: number;
  readonly rock: Uint8Array<ArrayBuffer>;

  constructor(maps: MoonMaps, readonly radius: number) {
    this.near = maps.near;
    this.far = maps.far;
    this.micro = maps.micro;
    this.rock = maps.rock;
    this.microSize = Math.sqrt(maps.micro.length);
  }

  private blend(x: number, z: number, near: Float32Array, far: Float32Array): number {
    const half = (this.near.size * this.near.cell) / 2;
    const { center } = this.near;
    const t = smooth(half * NEAR_BLEND[0], half * NEAR_BLEND[1], Math.max(Math.abs(x - center.x), Math.abs(z - center.z)));
    const a = t < 1 ? sampleLayer(this.near, near, x, z) : 0;
    const b = t > 0 ? sampleLayer(this.far, far, x, z) : 0;
    return a + (b - a) * t;
  }

  /** Height above the mean radius without the smallest craters. */
  relief(x: number, z: number): number {
    return this.blend(x, z, this.near.heights, this.far.heights);
  }

  /** The part of a height that the curve of the Moon takes. */
  curve(dx: number, dz: number): number {
    return (dx * dx + dz * dz) / (2 * this.radius);
  }

  /** Height above the plane that touches the center of the near layer, at a vertex of the finest mesh. */
  private vertex(x: number, z: number): number {
    const mask = this.microSize - 1;
    const scale = this.microSize / MICRO_WIDTH;
    const i = Math.round(x * scale + this.microSize / 2) & mask;
    const j = Math.round(z * scale + this.microSize / 2) & mask;
    const micro = this.micro[j * this.microSize + i]! * smooth(SMOOTH_RADIUS, SMOOTH_RADIUS + 14, Math.hypot(x, z));
    return this.relief(x, z) + micro - this.curve(x - this.near.center.x, z - this.near.center.z);
  }

  /** The height of the visible ground near the player. */
  height(x: number, z: number): number {
    const i = Math.floor(x / FINE_STEP);
    const j = Math.floor(z / FINE_STEP);
    const u = x / FINE_STEP - i;
    const v = z / FINE_STEP - j;
    const at = (a: number, b: number) => this.vertex((i + a) * FINE_STEP, (j + b) * FINE_STEP);
    const b = at(1, 0);
    const c = at(0, 1);
    if (u + v <= 1) {
      const a = at(0, 0);
      return a + (b - a) * u + (c - a) * v;
    }
    const d = at(1, 1);
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  albedo(x: number, z: number): number {
    return this.blend(x, z, this.near.albedo, this.far.albedo);
  }
}
