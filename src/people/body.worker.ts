import type { CrewMember } from '../core/types';
import { bodyGeometry } from './body';

/** The attributes of a geometry without an index. */
export type BodyData = { name: string; array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>; itemSize: number }[];

/** Answers each `CrewMember` with its `BodyData`. */
addEventListener('message', ({ data }: MessageEvent<CrewMember>) => {
  const { attributes } = bodyGeometry(data);
  const body = Object.entries(attributes).map(([name, { array, itemSize }]) => ({ name, array, itemSize })) as BodyData;
  postMessage(body, { transfer: body.map(({ array }) => array.buffer) });
});
