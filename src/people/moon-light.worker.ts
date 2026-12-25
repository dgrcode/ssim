import { DataUtils } from 'three';
import { buildFar, buildMoonMaps, buildNear, sampleLayer, type Layer, type MoonMaps } from './moon-field';
import { castHorizon, type Horizon, type SunDirection } from './moon-horizon';
import { slopeData } from './moon-slope';
import type { Place } from './terrain-height';

export interface MoonBuild {
  flatRadius: number;
  /** Radius of the Moon in m. */
  radius: number;
  low: boolean;
}

/** Asks for the light of the ground with these centers of the two layers. `send` selects the layers that the answer must contain. */
export interface MoonTask {
  sun: SunDirection;
  near: Place;
  far: Place;
  send: { near: boolean; far: boolean };
}

/** A layer with the data of its slope texture. See `slopeData`. */
export interface SlopedLayer {
  layer: Layer;
  slope: Uint16Array<ArrayBuffer>;
}

/** The first answer of the worker. */
export interface MoonStart {
  maps: MoonMaps;
  nearSlope: Uint16Array<ArrayBuffer>;
  farSlope: Uint16Array<ArrayBuffer>;
}

/** Two half floats for each texel: the depth of the ground below the edge of the shadow in m, and the width of the soft edge in m. */
export interface LightMaps {
  near: Uint16Array<ArrayBuffer>;
  far: Uint16Array<ArrayBuffer>;
}

export interface MoonAnswer {
  light: LightMaps;
  near?: SlopedLayer;
  far?: SlopedLayer;
}

/** The angular width of the Sun in rad. */
const SUN_WIDTH = 0.0093;

/** The layers with the curve of the Moon in the heights. The Moon is level at the center of the near layer. */
interface Curved {
  near: Layer;
  far: Layer;
}

/** `home` has the layers at the site. */
let setup: { build: MoonBuild; home: { near: Layer; far: Layer }; near: Layer; far: Layer; curved: Curved } | null = null;

function curve(layer: Layer, level: Place, radius: number): Layer {
  const { center, size, cell, heights } = layer;
  const out = new Float32Array(heights);
  for (let j = 0; j < size; j++) {
    const z = center.z - level.z + (j - size / 2) * cell;
    for (let i = 0; i < size; i++) out[j * size + i]! -= ((center.x - level.x + (i - size / 2) * cell) ** 2 + z * z) / (2 * radius);
  }
  return { ...layer, heights: out };
}

const curveAll = (near: Layer, far: Layer, radius: number): Curved => ({ near: curve(near, near.center, radius), far: curve(far, near.center, radius) });

/** A copy of a layer that can leave the worker, with its slopes. */
function send(layer: Layer): SlopedLayer {
  return { layer: { ...layer, heights: layer.heights.slice(), albedo: layer.albedo.slice() }, slope: slopeOf(layer) };
}

const slopeOf = ({ heights, size, cell, albedo }: Layer) => slopeData(heights, size, cell, albedo, false);

/** Removes the steps of one texel from the edges of the shadows. */
function blur(values: Float32Array, size: number): Float32Array {
  const rows = new Float32Array(values);
  for (let n = 1; n < values.length - 1; n++) rows[n] = values[n - 1]! * 0.25 + values[n]! * 0.5 + values[n + 1]! * 0.25;
  const out = new Float32Array(rows);
  for (let n = size; n < values.length - size; n++) out[n] = rows[n - size]! * 0.25 + rows[n]! * 0.5 + rows[n + size]! * 0.25;
  return out;
}

function encode(layer: Layer, ground: Float32Array, horizon: Horizon, slope: number): Uint16Array<ArrayBuffer> {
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

function lightOf({ near, far }: Curved, sun: SunDirection): LightMaps {
  const slope = Math.max(0, sun.y) / Math.max(1e-6, Math.hypot(sun.x, sun.z));
  const wide = castHorizon(far, far.heights, sun);
  const { x: cx, z: cz } = near.center;
  const close = castHorizon(near, near.heights, sun, (x, z) => [sampleLayer(far, wide.height, cx + x, cz + z), sampleLayer(far, wide.distance, cx + x, cz + z)]);
  return { near: encode(near, near.heights, close, slope), far: encode(far, far.heights, wide, slope) };
}

/** Answers a `MoonBuild` with a `MoonStart`, and each later `MoonTask` with a `MoonAnswer`. */
addEventListener('message', ({ data }: MessageEvent<MoonBuild | MoonTask>) => {
  if ('low' in data) {
    const maps = buildMoonMaps(data.flatRadius, data.low);
    setup = { build: data, home: maps, near: maps.near, far: maps.far, curved: curveAll(maps.near, maps.far, data.radius) };
    const start: MoonStart = { maps, nearSlope: slopeOf(maps.near), farSlope: slopeOf(maps.far) };
    postMessage(start, { transfer: [start.nearSlope.buffer, start.farSlope.buffer] });
    return;
  }
  if (!setup) return;
  const { flatRadius, low, radius } = setup.build;
  const { near, far, home } = setup;
  const at = (layer: Layer, { x, z }: Place) => layer.center.x === x && layer.center.z === z;
  setup.near = [near, home.near].find((layer) => at(layer, data.near)) ?? buildNear(flatRadius, low, data.near);
  setup.far = [far, home.far].find((layer) => at(layer, data.far)) ?? buildFar(flatRadius, low, data.far);
  if (setup.near !== near || setup.far !== far) setup.curved = curveAll(setup.near, setup.far, radius);
  const answer: MoonAnswer = { light: lightOf(setup.curved, data.sun), ...(data.send.near && { near: send(setup.near) }), ...(data.send.far && { far: send(setup.far) }) };
  const layers = [answer.near, answer.far].flatMap((part) => (part ? [part.layer.heights.buffer, part.layer.albedo.buffer, part.slope.buffer] : []));
  postMessage(answer, { transfer: [answer.light.near.buffer, answer.light.far.buffer, ...layers] });
});
