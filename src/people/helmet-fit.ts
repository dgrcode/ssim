import type { BufferGeometry } from 'three';
import type { Dims } from './dims';
import { HEAD_CENTER } from './head';
import { fitsInHelmet } from './helmet';
import { BONE_INDEX } from './palette';

/** Tells if a triangle of the head goes through the helmet or below it. */
function outsideHelmet(body: BufferGeometry, d: Dims): (triangle: number) => boolean {
  const position = body.getAttribute('position');
  const bone = body.getAttribute('skinIndex');
  const middle = d.hipY + d.spine + d.chest + d.neck + d.head * HEAD_CENTER;
  const out = (i: number) => bone.getX(i) === BONE_INDEX.head && !fitsInHelmet(position.getX(i) / d.head, (position.getY(i) - middle) / d.head, position.getZ(i) / d.head);
  return (triangle) => out(triangle * 3) || out(triangle * 3 + 1) || out(triangle * 3 + 2);
}

/** Moves the triangles that have no space in the helmet to the end of a body without an index. */
export function sortForHelmet(body: BufferGeometry, d: Dims): BufferGeometry {
  const outside = outsideHelmet(body, d);
  const kept: number[] = [];
  const hidden: number[] = [];
  const count = body.getAttribute('position').count / 3;
  for (let i = 0; i < count; i++) (outside(i) ? hidden : kept).push(i);
  if (!hidden.length) return body;
  const first = hidden[0]!;
  const order = [...kept.slice(first), ...hidden];
  for (const { array, itemSize } of Object.values(body.attributes)) {
    const size = itemSize * 3;
    const old = array.slice(first * size);
    order.forEach((from, n) => {
      const source = (from - first) * size;
      const target = (first + n) * size;
      for (let k = 0; k < size; k++) array[target + k] = old[source + k]!;
    });
  }
  return body;
}

/** The number of vertices to draw while the helmet is on. The body must come from `sortForHelmet`. */
export function countWithHelmet(body: BufferGeometry, d: Dims): number {
  const outside = outsideHelmet(body, d);
  let triangles = body.getAttribute('position').count / 3;
  while (triangles > 0 && outside(triangles - 1)) triangles--;
  return triangles * 3;
}
