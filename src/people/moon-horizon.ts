import type { Layer } from './moon-field';

export interface SunDirection {
  /** East, up, and south parts of the direction to the Sun in the site frame. */
  x: number;
  y: number;
  z: number;
}

/** For each texel, the height that the shadow reaches, and the distance to the ground that makes the shadow. */
export interface Horizon {
  height: Float32Array<ArrayBuffer>;
  distance: Float32Array<ArrayBuffer>;
}

const NONE = -1e4;

/**
 * Finds the shadows of a height map. `heights` includes the curve of the Moon.
 * `outer` gives the shadow that comes from outside of the map: the height and the distance.
 */
export function castHorizon(layer: Pick<Layer, 'size' | 'cell'>, heights: Float32Array, sun: SunDirection, outer?: (x: number, z: number) => [number, number]): Horizon {
  const { size, cell } = layer;
  const flat = Math.max(1e-6, Math.hypot(sun.x, sun.z));
  const alongX = Math.abs(sun.x) >= Math.abs(sun.z);
  const major = (alongX ? sun.x : sun.z) / flat;
  const minor = (alongX ? sun.z : sun.x) / flat;
  const direction = major >= 0 ? 1 : -1;
  const shift = minor / Math.max(1e-6, Math.abs(major));
  const length = cell / Math.max(1e-6, Math.abs(major));
  const drop = length * (Math.max(0.002, sun.y) / flat);
  const height = new Float32Array(size * size);
  const distance = new Float32Array(size * size);
  const lineStep = alongX ? 1 : size;
  const itemStep = alongX ? size : 1;
  const step = Math.floor(shift);
  const part = shift - step;

  for (let k = 0; k < size; k++) {
    const line = direction > 0 ? size - 1 - k : k;
    for (let item = 0; item < size; item++) {
      const n = line * lineStep + item * itemStep;
      const a = item + step;
      if (k === 0 || a < 0 || a + 1 >= size) {
        const i = alongX ? line : item;
        const j = alongX ? item : line;
        const [h, t] = outer?.((i - size / 2) * cell, (j - size / 2) * cell) ?? [NONE, 0];
        height[n] = h;
        distance[n] = t;
        continue;
      }
      const p = (line + direction) * lineStep + a * itemStep;
      const q = p + itemStep;
      const shadedP = height[p]! > heights[p]!;
      const shadedQ = height[q]! > heights[q]!;
      const hp = shadedP ? height[p]! : heights[p]!;
      const hq = shadedQ ? height[q]! : heights[q]!;
      height[n] = hp + (hq - hp) * part - drop;
      distance[n] = (shadedP ? distance[p]! : 0) * (1 - part) + (shadedQ ? distance[q]! : 0) * part + length;
    }
  }
  return { height, distance };
}
