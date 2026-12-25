/** The shadows of the hills of a height map, as the light maps of `src/core/terrainShade.ts`. */
import { DataUtils } from 'three';
import { sampleLayer, type HeightLayer } from './moon-field';
import { castHorizon, type Horizon, type SunDirection } from './moon-horizon';
import type { Place } from './terrain-height';

/** Two half floats for each texel: the depth of the ground below the edge of the shadow in m, and the width of the soft edge in m. */
export interface LightMaps {
  near: Uint16Array<ArrayBuffer>;
  far: Uint16Array<ArrayBuffer>;
}

/** Two layers with the curve of the body in the heights. The body is level at the center of the near layer. */
export interface Curved {
  near: HeightLayer;
  far: HeightLayer;
}

function curve(layer: HeightLayer, level: Place, radius: number): HeightLayer {
  const { center, size, cell, heights } = layer;
  const out = new Float32Array(heights);
  for (let j = 0; j < size; j++) {
    const z = center.z - level.z + (j - size / 2) * cell;
    for (let i = 0; i < size; i++) out[j * size + i]! -= ((center.x - level.x + (i - size / 2) * cell) ** 2 + z * z) / (2 * radius);
  }
  return { ...layer, heights: out };
}

/** Puts the curve of a body with the radius `radius` into two layers. */
export const curveAll = (near: HeightLayer, far: HeightLayer, radius: number): Curved => ({ near: curve(near, near.center, radius), far: curve(far, near.center, radius) });

/** Removes the steps of one texel from the edges of the shadows. */
function blur(values: Float32Array, size: number): Float32Array {
  const rows = new Float32Array(values);
  for (let n = 1; n < values.length - 1; n++) rows[n] = values[n - 1]! * 0.25 + values[n]! * 0.5 + values[n + 1]! * 0.25;
  const out = new Float32Array(rows);
  for (let n = size; n < values.length - size; n++) out[n] = rows[n - size]! * 0.25 + rows[n]! * 0.5 + rows[n + size]! * 0.25;
  return out;
}

function encode(layer: HeightLayer, ground: Float32Array, horizon: Horizon, slope: number, sunWidth: number): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(ground.length * 2);
  const { size } = layer;
  const soft = layer.cell * Math.max(0.08, slope) * 0.8;
  const height = blur(horizon.height, size);
  const distance = blur(horizon.distance, size);
  for (let n = 0; n < ground.length; n++) {
    out[n * 2] = DataUtils.toHalfFloat(Math.min(500, Math.max(-20, height[n]! - ground[n]!)));
    out[n * 2 + 1] = DataUtils.toHalfFloat(soft + distance[n]! * sunWidth);
  }
  return out;
}

/** Calculates the shadows of the hills. `sunWidth` is the angular width of the Sun in rad. */
export function lightOf({ near, far }: Curved, sun: SunDirection, sunWidth: number): LightMaps {
  const slope = Math.max(0, sun.y) / Math.max(1e-6, Math.hypot(sun.x, sun.z));
  const wide = castHorizon(far, far.heights, sun);
  const { x: cx, z: cz } = near.center;
  const close = castHorizon(near, near.heights, sun, (x, z) => [sampleLayer(far, wide.height, cx + x, cz + z), sampleLayer(far, wide.distance, cx + x, cz + z)]);
  return { near: encode(near, near.heights, close, slope, sunWidth), far: encode(far, far.heights, wide, slope, sunWidth) };
}
