import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** The signed distance from a point to a surface. It is negative inside. */
export type Sdf = (x: number, y: number, z: number) => number;

export const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Interpolates a value from points that have increasing positions. */
export function curve(points: [number, number][], at: number): number {
  if (at <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [x, v] = points[i]!;
    const [x0, v0] = points[i - 1]!;
    if (at <= x) return lerp(v0, v, smoothstep(x0, x, at));
  }
  return points[points.length - 1]![1];
}

export const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf => (x, y, z) => {
  const [a, b, c] = [(x - cx) / rx, (y - cy) / ry, (z - cz) / rz];
  const k = Math.hypot(a, b, c);
  return k < 1e-6 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / Math.hypot(a / rx, b / ry, c / rz);
};

export type P3 = readonly [number, number, number];

/** A rod with a different radius at each end. */
export const rod = (a: P3, b: P3, ra: number, rb = ra): Sdf => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
    return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - lerp(ra, rb, t);
  };
};

/** Joins two distances. `k` is the size of the soft transition. */
export function join(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

export const carve = (a: number, b: number, k: number) => -join(-a, b, k);

export function gradient(sdf: Sdf, p: Vector3, out: Vector3): Vector3 {
  const e = 0.004;
  return out.set(
    sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z),
    sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z),
    sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e),
  ).normalize();
}

/** Finds the outermost surface point on the ray from `from` along the unit vector `direction`. */
export function surfacePoint(sdf: Sdf, from: Vector3, direction: Vector3, out: Vector3): Vector3 {
  let t = 1.8;
  for (let i = 0; i < 60; i++) {
    const d = sdf(from.x + direction.x * t, from.y + direction.y * t, from.z + direction.z * t);
    t -= d * 0.85;
    if (Math.abs(d) < 2e-4) break;
  }
  return out.copy(from).addScaledVector(direction, t);
}

/** The unit vector for an azimuth and an angle from the top. Azimuth 0 is the face direction (-Z). */
export const polar = (azimuth: number, angle: number, out = new Vector3()) =>
  out.set(Math.sin(angle) * Math.sin(azimuth), Math.cos(angle), -Math.sin(angle) * Math.cos(azimuth));

/** Makes a mesh from rows of points. Each row is a closed loop. */
export function loft(rows: Vector3[][], normals?: Vector3[][]): BufferGeometry {
  const n = rows[0]!.length;
  const flat = (list: Vector3[][]) => new BufferAttribute(new Float32Array(list.flat().flatMap((p) => [p.x, p.y, p.z])), 3);
  const index: number[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', flat(rows));
  g.setIndex(index);
  if (normals) g.setAttribute('normal', flat(normals));
  else g.computeVertexNormals();
  return g;
}

export interface StrandShape {
  width: (t: number) => number;
  thickness: (t: number) => number;
  /** The direction of the flat side at a point. */
  out: (p: Vector3) => Vector3;
  sides?: number;
  /** From 0 to 1: how much the shading follows `out` in place of the strand surface. */
  soft?: number;
}

/** Makes a flat strand along `path`, for example a lock of hair or an eyebrow. */
export function strand(path: Vector3[], { width, thickness, out, sides = 5, soft = 0 }: StrandShape): BufferGeometry {
  const rows: Vector3[][] = [];
  const normals: Vector3[][] = [];
  const tangent = new Vector3();
  path.forEach((p, i) => {
    const t = i / (path.length - 1);
    tangent.copy(path[Math.min(path.length - 1, i + 1)]!).sub(path[Math.max(0, i - 1)]!).normalize();
    const outward = out(p).clone();
    const up = outward.clone().addScaledVector(tangent, -outward.dot(tangent)).normalize();
    const side = new Vector3().crossVectors(up, tangent);
    const [w, h] = [Math.max(1e-4, width(t)), Math.max(1e-4, thickness(t))];
    const row: Vector3[] = [];
    const rowNormals: Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const a = Math.PI / 2 + (j / sides) * Math.PI * 2;
      row.push(p.clone().addScaledVector(side, Math.cos(a) * w).addScaledVector(up, Math.sin(a) * h));
      rowNormals.push(new Vector3().addScaledVector(side, Math.cos(a) / w).addScaledVector(up, Math.sin(a) / h).normalize().lerp(outward, soft).normalize());
    }
    rows.push(row);
    normals.push(rowNormals);
  });
  return loft(rows, normals);
}
