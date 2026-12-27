import {
  BufferAttribute, BufferGeometry, CapsuleGeometry, Color, CylinderGeometry, Euler, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];

export interface Placement {
  at?: V3;
  turn?: V3;
  scale?: V3;
  rough?: number;
}

export function place(geometry: BufferGeometry, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] }: Placement): BufferGeometry {
  return geometry.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...scale)));
}

/** Collects colored parts that follow one bone each, and merges them into one geometry. */
export class PartList {
  private parts: BufferGeometry[] = [];
  private offsets = new Map<number, Vector3>();

  /** Adds `offset` to all later parts of `bone`. */
  offset(bone: number, offset: Vector3) {
    this.offsets.set(bone, offset);
  }

  /** Adds a part in the rest pose that follows two bones. `weights` gives the bones and the share of the second bone. */
  addSkinned(geometry: BufferGeometry, tint: (p: Vector3) => Color, weights: (p: Vector3) => [number, number, number], rough = 0.82) {
    this.add(0, geometry, tint, { rough });
    const part = this.parts[this.parts.length - 1]!;
    const position = part.getAttribute('position');
    const point = new Vector3();
    for (let i = 0; i < position.count; i++) {
      const [a, b, share] = weights(point.fromBufferAttribute(position, i));
      part.getAttribute('skinIndex').setXY(i, a, b);
      part.getAttribute('skinWeight').setXY(i, 1 - share, share);
    }
  }

  /** Adds a part that follows one bone. `tint` gets each vertex of `geometry` once, in the order of the vertices. */
  add(bone: number, geometry: BufferGeometry, tint: number | ((p: Vector3) => Color), placement: Placement = {}) {
    place(geometry, placement);
    const shift = this.offsets.get(bone);
    if (shift) geometry.translate(shift.x, shift.y, shift.z);
    geometry.deleteAttribute('uv');
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    const flat = typeof tint === 'number' ? new Color(tint) : null;
    const point = new Vector3();
    for (let i = 0; i < position.count; i++) {
      const c = flat ?? (tint as (p: Vector3) => Color)(shift ? point.fromBufferAttribute(position, i).sub(shift) : point.fromBufferAttribute(position, i));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const count = g.getAttribute('position').count;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    const rough = new Float32Array(count).fill(placement.rough ?? 0.75);
    for (let i = 0; i < count; i++) {
      skinIndex[i * 4] = bone;
      skinWeight[i * 4] = 1;
    }
    g.setAttribute('aRough', new BufferAttribute(rough, 1));
    g.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
    this.parts.push(g);
  }

  build(): BufferGeometry {
    const merged = mergeGeometries(this.parts);
    this.parts = [];
    this.offsets.clear();
    return merged;
  }
}

export const ball = (radius: number, detail = 12) => new SphereGeometry(radius, detail, Math.max(6, Math.round(detail * 0.7)));
export const capsule = (radius: number, length: number) => new CapsuleGeometry(radius, length, 3, 10);
export const tube = (top: number, bottom: number, length: number, open = false) => new CylinderGeometry(top, bottom, length, 12, 1, open);
export const ring = (radius: number, thickness: number, arc = Math.PI * 2, segments = 20) => new TorusGeometry(radius, thickness, segments > 20 ? 10 : 6, segments, arc);
export const box = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);

/**
 * Makes a cap on a sphere. `limit` gives the largest angle from the top pole for each azimuth.
 * Azimuth 0 is the face direction (-Z).
 */
export function dome(radius: number, limit: (azimuth: number) => number, segments = 40, rings = 16): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const point = (a: number, t: number) => {
    const angle = t * limit(a);
    const n: V3 = [Math.sin(angle) * Math.sin(a), Math.cos(angle), -Math.sin(angle) * Math.cos(a)];
    return n;
  };
  const push = (n: V3) => {
    positions.push(n[0] * radius, n[1] * radius, n[2] * radius);
    normals.push(...n);
  };
  for (let s = 0; s < segments; s++) {
    const a = -Math.PI + (s / segments) * Math.PI * 2;
    const b = -Math.PI + ((s + 1) / segments) * Math.PI * 2;
    for (let r = 0; r < rings; r++) {
      const p = point(a, r / rings);
      const q = point(b, r / rings);
      const u = point(a, (r + 1) / rings);
      const v = point(b, (r + 1) / rings);
      for (const n of [p, q, u, q, v, u]) push(n);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  return g;
}
