/** The small details of the ground of a body that the mesh cannot show, as a texture that repeats. */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { seeded } from './look';

const SIZE = 512;
/** The number of polygons between cracks along one side of the tile. */
const CRACK_CELLS = 6;
/** The largest slope that the tile can hold, for a tile with a width of 1. */
export const TILE_SLOPE = 8;

export interface Detail {
  /** The number of small pits. */
  pits: number;
  /** The depth of the lumps, relative to the width of the tile. */
  lumps: number;
  /** The depth of the cracks, relative to the width of the tile. */
  cracks: number;
  /** The number of small round stones. */
  stones: number;
}

const wrap = (v: number, period: number) => ((v % period) + period) % period;
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise from -1 to 1 that repeats after `period` cells. */
function lattice(period: number, random: () => number) {
  const values = Float32Array.from({ length: period * period }, () => random() * 2 - 1);
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = ease(x - ix);
    const v = ease(y - iy);
    const at = (i: number, j: number) => values[wrap(j, period) * period + wrap(i, period)]!;
    const above = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
    return above + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u - above) * v;
  };
}

/** How near a point is to a crack between the polygons, from 0 to 1. `corners` has one point for each cell. */
function crackAt(corners: Float32Array, x: number, y: number): number {
  let first = Infinity;
  let second = Infinity;
  for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
      const n = (wrap(j, CRACK_CELLS) * CRACK_CELLS + wrap(i, CRACK_CELLS)) * 2;
      const d = Math.hypot(i + corners[n]! - x, j + corners[n + 1]! - y);
      if (d < first) [first, second] = [d, first];
      else if (d < second) second = d;
    }
  }
  return Math.max(0, 1 - (second - first) * 16);
}

/**
 * The pixels of the tile. Red and green are the slope to the east and to the south (0.5 is flat, the range is `TILE_SLOPE`).
 * Blue is the brightness with a mean of 0.5. Alpha is not used.
 */
export function detailPixels({ pits, lumps, cracks, stones }: Detail, size = SIZE): Uint8Array<ArrayBuffer> {
  const random = seeded(4021);
  const octaves = [8, 17, 37, 79].map((period) => ({ period, noise: lattice(period, random) }));
  const bend = [lattice(9, random), lattice(9, random)] as const;
  const corners = Float32Array.from({ length: CRACK_CELLS * CRACK_CELLS * 2 }, () => random());
  const fine = lattice(131, random);
  const height = new Float32Array(size * size);
  const bright = new Float32Array(size * size);
  for (let j = 0, n = 0; j < size; j++) {
    for (let i = 0; i < size; i++, n++) {
      const u = i / size;
      const v = j / size;
      let h = 0;
      for (const { period, noise } of octaves) h += (noise(u * period, v * period) * lumps * 8) / period;
      const line = cracks ? crackAt(corners, u * CRACK_CELLS + bend[0](u * 9, v * 9) * 0.22, v * CRACK_CELLS + bend[1](u * 9, v * 9) * 0.22) : 0;
      h -= line * cracks;
      height[n] = h;
      bright[n] = fine(u * 131, v * 131) * 0.16 + octaves[1]!.noise(u * 17 + 3, v * 17 + 5) * 0.14 - line * Math.min(0.25, cracks * 30);
    }
  }
  const stamp = (x: number, y: number, r: number, shape: (q: number, n: number) => void) => {
    const reach = Math.ceil(r * 1.6);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const q = Math.hypot(Math.floor(x) + i - x, Math.floor(y) + j - y) / r;
        if (q < 1.6) shape(q, wrap(Math.floor(y) + j, size) * size + wrap(Math.floor(x) + i, size));
      }
    }
  };
  for (let pit = 0; pit < pits; pit++) {
    const r = 2 / (1 - random() * 0.93);
    const deep = (r / size) * (0.1 + 0.3 * random() ** 2);
    stamp(random() * size, random() * size, r, (q, n) => {
      height[n]! += q < 1 ? deep * (q * q - 1 + 0.3 * q ** 4) : deep * 0.3 * ((1.6 - q) / 0.6) ** 2;
      if (q > 0.8) bright[n]! += 0.06 * Math.max(0, 1 - Math.abs(q - 1) * 3);
    });
  }
  for (let stone = 0; stone < stones; stone++) {
    const r = 2 / (1 - random() * 0.85);
    const tone = random() * 0.3 - 0.08;
    stamp(random() * size, random() * size, r, (q, n) => {
      if (q >= 1) return;
      height[n]! += (r / size) * 0.6 * Math.sqrt(1 - q * q);
      bright[n] = tone + (1 - q) * 0.1;
    });
  }
  let mean = 0;
  for (const b of bright) mean += b / bright.length;
  const out = new Uint8Array(size * size * 4);
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let j = 0, n = 0; j < size; j++) {
    for (let i = 0; i < size; i++, n++) {
      const slope = (a: number, b: number) => byte(((height[a]! - height[b]!) * size) / 2 / TILE_SLOPE / 2 + 0.5);
      out[n * 4] = slope(j * size + wrap(i + 1, size), j * size + wrap(i - 1, size));
      out[n * 4 + 1] = slope(wrap(j + 1, size) * size + i, wrap(j - 1, size) * size + i);
      out[n * 4 + 2] = byte(bright[n]! - mean + 0.5);
      out[n * 4 + 3] = 255;
    }
  }
  return out;
}

export function createDetailTile(detail: Detail): DataTexture {
  const tile = new DataTexture(detailPixels(detail), SIZE, SIZE, RGBAFormat, UnsignedByteType);
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.magFilter = LinearFilter;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 4;
  tile.needsUpdate = true;
  return tile;
}
