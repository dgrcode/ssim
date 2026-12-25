import { buildFar, buildMoonMaps, buildNear, type Layer, type MoonMaps } from './moon-field';
import { curveAll, lightOf, type Curved, type LightMaps } from './hill-light';
import type { SunDirection } from './moon-horizon';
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

export interface MoonAnswer {
  light: LightMaps;
  near?: SlopedLayer;
  far?: SlopedLayer;
}

/** The angular width of the Sun in rad. */
const SUN_WIDTH = 0.0093;

/** `home` has the layers at the site. */
let setup: { build: MoonBuild; home: { near: Layer; far: Layer }; near: Layer; far: Layer; curved: Curved } | null = null;

/** A copy of a layer that can leave the worker, with its slopes. */
function send(layer: Layer): SlopedLayer {
  return { layer: { ...layer, heights: layer.heights.slice(), albedo: layer.albedo.slice() }, slope: slopeOf(layer) };
}

const slopeOf = ({ heights, size, cell, albedo }: Layer) => slopeData(heights, size, cell, albedo, false);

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
  const answer: MoonAnswer = { light: lightOf(setup.curved, data.sun, SUN_WIDTH), ...(data.send.near && { near: send(setup.near) }), ...(data.send.far && { far: send(setup.far) }) };
  const layers = [answer.near, answer.far].flatMap((part) => (part ? [part.layer.heights.buffer, part.layer.albedo.buffer, part.slope.buffer] : []));
  postMessage(answer, { transfer: [answer.light.near.buffer, answer.light.far.buffer, ...layers] });
});
