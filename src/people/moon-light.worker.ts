import { DataUtils } from 'three';
import { buildMoonMaps, sampleLayer, type Layer, type MoonMaps } from './moon-field';
import { castHorizon, type SunDirection } from './moon-horizon';

export interface MoonBuild {
  flatRadius: number;
  /** Radius of the Moon in m. */
  radius: number;
  low: boolean;
}

/** Two half floats for each texel: the depth of the ground below the edge of the shadow in m, and the width of the soft edge in m. */
export interface LightMaps {
  near: Uint16Array<ArrayBuffer>;
  far: Uint16Array<ArrayBuffer>;
}

/** The angular width of the Sun in rad. */
const SUN_WIDTH = 0.0093;

let setup: { near: Layer; far: Layer } | null = null;

function curved({ size, cell, heights }: Layer, radius: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(heights);
  for (let j = 0; j < size; j++) {
    const z = (j - size / 2) * cell;
    for (let i = 0; i < size; i++) out[j * size + i]! -= (((i - size / 2) * cell) ** 2 + z * z) / (2 * radius);
  }
  return out;
}

/** Removes the steps of one texel from the edges of the shadows. */
function blur(values: Float32Array, size: number): Float32Array {
  const rows = new Float32Array(values);
  for (let n = 1; n < values.length - 1; n++) rows[n] = values[n - 1]! * 0.25 + values[n]! * 0.5 + values[n + 1]! * 0.25;
  const out = new Float32Array(rows);
  for (let n = size; n < values.length - size; n++) out[n] = rows[n - size]! * 0.25 + rows[n]! * 0.5 + rows[n + size]! * 0.25;
  return out;
}

function encode(layer: Layer, ground: Float32Array, horizon: ReturnType<typeof castHorizon>, slope: number): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(ground.length * 2);
  const { size } = layer;
  const soft = layer.cell * Math.max(0.08, slope) * 0.8;
  const height = blur(horizon.height, size);
  const distance = blur(horizon.distance, size);
  for (let n = 0; n < ground.length; n++) {
    out[n * 2] = DataUtils.toHalfFloat(Math.min(500, Math.max(-20, height[n]! - ground[n]!)));
    out[n * 2 + 1] = DataUtils.toHalfFloat(soft + distance[n]! * SUN_WIDTH);
  }
  return out;
}

/** Answers a `MoonBuild` with `MoonMaps`, and each later `SunDirection` with `LightMaps`. */
addEventListener('message', ({ data }: MessageEvent<MoonBuild | SunDirection>) => {
  if ('low' in data) {
    const maps: MoonMaps = buildMoonMaps(data.flatRadius, data.low);
    setup = { near: { ...maps.near, heights: curved(maps.near, data.radius) }, far: { ...maps.far, heights: curved(maps.far, data.radius) } };
    postMessage(maps);
    return;
  }
  if (!setup) return;
  const { near, far } = setup;
  const slope = Math.max(0, data.y) / Math.max(1e-6, Math.hypot(data.x, data.z));
  const wide = castHorizon(far, far.heights, data);
  const close = castHorizon(near, near.heights, data, (x, z) => [sampleLayer(far, wide.height, x, z), sampleLayer(far, wide.distance, x, z)]);
  const maps: LightMaps = { near: encode(near, near.heights, close, slope), far: encode(far, far.heights, wide, slope) };
  postMessage(maps, { transfer: [maps.near.buffer, maps.far.buffer] });
});
