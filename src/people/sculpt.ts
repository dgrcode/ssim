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

/** The length of a vector. `Math.hypot` is many times slower in V8. */
const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

export const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf => (x, y, z) => {
  const a = (x - cx) / rx;
  const b = (y - cy) / ry;
  const c = (z - cz) / rz;
  const k = length(a, b, c);
  return k < 1e-6 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / length(a / rx, b / ry, c / rz);
};

export type P3 = readonly [number, number, number];

/** A rod with a different radius at each end. */
export const rod = (a: P3, b: P3, ra: number, rb = ra): Sdf => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = z - a[2];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
    return length(px - dx * t, py - dy * t, pz - dz * t) - lerp(ra, rb, t);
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

/** Keeps the part of an indexed mesh where the value is positive. `values` has one value for each vertex. The cut goes through the triangles. */
export function clip(mesh: BufferGeometry, values: number[]): BufferGeometry {
  const position = mesh.getAttribute('position');
  const normal = mesh.getAttribute('normal');
  const index = mesh.index!;
  const positions: number[] = [];
  const normals: number[] = [];
  const [p, q] = [new Vector3(), new Vector3()];
  const order: number[] = [];
  const made = new Map<number, number>();
  const push = (from: number, to: number, t: number) => {
    const key = Math.min(from, to) * position.count + Math.max(from, to);
    const known = made.get(key);
    order.push(known ?? positions.length / 3);
    if (known !== undefined) return;
    made.set(key, positions.length / 3);
    p.fromBufferAttribute(position, from).lerp(q.fromBufferAttribute(position, to), t);
    positions.push(p.x, p.y, p.z);
    p.fromBufferAttribute(normal, from).lerp(q.fromBufferAttribute(normal, to), t).normalize();
    normals.push(p.x, p.y, p.z);
  };
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const outline: [number, number, number][] = [];
    corners.forEach((from, k) => {
      const to = corners[(k + 1) % 3]!;
      const [a, b] = [values[from]!, values[to]!];
      if (a > 0) outline.push([from, from, 0]);
      if (a > 0 !== b > 0) outline.push([from, to, a / (a - b)]);
    });
    for (let k = 1; k < outline.length - 1; k++) for (const corner of [outline[0]!, outline[k]!, outline[k + 1]!]) push(...corner);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  g.setIndex(order);
  return g;
}

/** A round cord along a closed line. `out` gives a direction that is not parallel to the line. */
export function cord(line: Vector3[], radius: number, out: (p: Vector3) => Vector3, sides = 8): BufferGeometry {
  const n = line.length;
  const rows = line.map((p, i) => {
    const tangent = line[(i + 1) % n]!.clone().sub(line[(i + n - 1) % n]!).normalize();
    const across = new Vector3().crossVectors(out(p), tangent).normalize();
    const up = new Vector3().crossVectors(tangent, across);
    return Array.from({ length: sides }, (_, j) => {
      const a = (j / sides) * Math.PI * 2;
      return p.clone().addScaledVector(across, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
    });
  });
  const mesh = loft([...rows, rows[0]!]);
  const normal = mesh.getAttribute('normal');
  const v = new Vector3();
  for (let j = 0; j < sides; j++) {
    const last = n * sides + j;
    v.fromBufferAttribute(normal, j).add(new Vector3().fromBufferAttribute(normal, last)).normalize();
    for (const i of [j, last]) normal.setXYZ(i, v.x, v.y, v.z);
  }
  return mesh;
}
