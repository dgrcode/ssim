/** The pattern of cracked rock on Venus, as a texture that repeats. */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, UnsignedByteType } from 'three';
import { seeded } from './look';

const SIZE = 512;
/** The number of slabs along one side of the tile. */
const SLABS = 16;
/** The width in m of the ground that one tile covers. */
export const TILE_WIDTH = SLABS / 0.62;
/** Waves of the grain and of the bend of the cracks along one side of the tile. */
const GRAIN_WAVES = 111;
const BEND_WAVES = 18;
/** The largest bend of a crack, in slabs. */
const BEND = 0.35;

const wrap = (v: number, period: number) => ((v % period) + period) % period;
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth noise from about -1 to 1 that repeats after `waves`. */
function gradientNoise(waves: number, seed: number): (x: number, y: number) => number {
  const random = seeded(seed);
  const angles = Float32Array.from({ length: waves * waves }, () => random() * Math.PI * 2);
  const corner = (ix: number, iy: number, x: number, y: number) => {
    const angle = angles[wrap(iy, waves) * waves + wrap(ix, waves)]!;
    return Math.cos(angle) * x + Math.sin(angle) * y;
  };
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = ease(fx);
    const above = corner(ix, iy, fx, fy) * (1 - u) + corner(ix + 1, iy, fx - 1, fy) * u;
    const below = corner(ix, iy + 1, fx, fy - 1) * (1 - u) + corner(ix + 1, iy + 1, fx - 1, fy - 1) * u;
    return (above + (below - above) * ease(fy)) * 1.4;
  };
}

/** The pixels of the tile, with two values from 0 to 1 for each: the distance from the nearest crack in slabs, and the grain with a mean of 0.5. */
export function slabPixels(size = SIZE): Float32Array {
  const random = seeded(811);
  /** One point in each cell of three layers. The visible slabs are a cut through the middle layer. */
  const points = Float32Array.from({ length: SLABS * SLABS * 9 }, () => random());
  const grain = gradientNoise(GRAIN_WAVES, 812);
  const bendX = gradientNoise(BEND_WAVES, 813);
  const bendY = gradientNoise(BEND_WAVES, 814);
  const pixels = new Float32Array(size * size * 2);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      const x = u * SLABS + bendX(u * BEND_WAVES, v * BEND_WAVES) * BEND;
      const y = v * SLABS + bendY(u * BEND_WAVES, v * BEND_WAVES) * BEND;
      const cx = Math.floor(x), cy = Math.floor(y);
      let first = Infinity, second = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cell = (wrap(cy + dy, SLABS) * SLABS + wrap(cx + dx, SLABS)) * 9;
          for (let layer = 0; layer < 3; layer++) {
            const n = cell + layer * 3;
            const d = (cx + dx + points[n]! - x) ** 2 + (cy + dy + points[n + 1]! - y) ** 2 + (layer - 1 + points[n + 2]!) ** 2;
            if (d < first) [first, second] = [d, first];
            else if (d < second) second = d;
          }
        }
      }
      const at = (j * size + i) * 2;
      pixels[at] = Math.min(Math.sqrt(second) - Math.sqrt(first), 1);
      pixels[at + 1] = Math.min(Math.max(grain(u * GRAIN_WAVES, v * GRAIN_WAVES) * 0.5 + 0.5, 0), 1);
    }
  }
  return pixels;
}

export function createSlabTile(): DataTexture {
  const tile = new DataTexture(Uint8Array.from(slabPixels(), (value) => Math.round(value * 255)), SIZE, SIZE, RGFormat, UnsignedByteType);
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.magFilter = LinearFilter;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 8;
  tile.needsUpdate = true;
  return tile;
}
