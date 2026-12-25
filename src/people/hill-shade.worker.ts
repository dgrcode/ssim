import { curveAll, lightOf, type Curved, type LightMaps } from './hill-light';
import { fillLayer, shadeRelief, shadeSize, type ShadedBody } from './hill-shade';
import type { HeightLayer } from './moon-field';
import type { SunDirection } from './moon-horizon';
import type { Place } from './terrain-height';

/** Asks for the shadows of the hills of a body, with these centers of the two maps. */
export interface ShadeTask {
  body: ShadedBody;
  radius: number;
  flatRadius: number;
  low: boolean;
  /** The direction to the Sun in the frame of the ground at `near`. */
  sun: SunDirection;
  /** The angular width of the Sun in rad. */
  sunWidth: number;
  near: Place;
  far: Place;
  /** True when the answer must contain the heights of the near map. */
  sendHeights: boolean;
}

export interface ShadeAnswer {
  body: ShadedBody;
  light: LightMaps;
  heights?: Float32Array<ArrayBuffer>;
}

/** The maps of the last task. */
let last: { body: ShadedBody; near: HeightLayer; far: HeightLayer; curved: Curved } | null = null;

const at = (layer: HeightLayer, { x, z }: Place) => layer.center.x === x && layer.center.z === z;

/** Answers each `ShadeTask` with a `ShadeAnswer`. */
addEventListener('message', ({ data }: MessageEvent<ShadeTask>) => {
  const { body, radius, flatRadius } = data;
  const old = last?.body === body ? last : null;
  const { size, nearCell, farCell } = shadeSize(body, radius, data.low);
  const relief = shadeRelief(body);
  const near = old && at(old.near, data.near) ? old.near : fillLayer(relief, flatRadius, size, nearCell, data.near, old?.near ?? null);
  const far = old && at(old.far, data.far) ? old.far : fillLayer(relief, flatRadius, size, farCell, data.far, old?.far ?? null);
  const curved = old && old.near === near && old.far === far ? old.curved : curveAll(near, far, radius);
  last = { body, near, far, curved };
  const light = lightOf(curved, data.sun, data.sunWidth);
  const heights = data.sendHeights ? near.heights.slice() : undefined;
  postMessage({ body, light, ...(heights && { heights }) } satisfies ShadeAnswer, { transfer: [light.near.buffer, light.far.buffer, ...(heights ? [heights.buffer] : [])] });
});
