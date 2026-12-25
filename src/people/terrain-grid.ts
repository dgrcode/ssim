import { Color } from 'three';
import type { Place, Terrain } from './terrain-height';

/** The values of each vertex: the relief in m, the red, green, and blue parts of the color, and the east and south parts of the normal. */
export const VALUES = 6;
/** The grid goes this far beyond the visible ground, because the player is not always at its center. In m. */
const MARGIN = 300;
/** The time in s in which the ground changes from the old grid to the new grid. */
const BLEND_SECONDS = 1.5;

export type Paint = (x: number, z: number, height: number, out: Color) => Color;

/**
 * A polar grid of the terrain around the player. The mesh and the walking height use the same triangles.
 * Ring 0 is the center. The rings are 2 m apart near the center and farther apart with distance.
 * `move`, `work`, and `commit` give the grid a new center. The ground then changes gradually, so that nothing jumps.
 */
export class TerrainGrid {
  readonly radii: number[] = [0];
  center: Place = { x: 0, z: 0 };
  /** `VALUES` numbers for each vertex, by ring, then by segment. */
  readonly values: Float32Array<ArrayBuffer>;
  /** The values that the vertices had in the grid before. */
  readonly before: Float32Array<ArrayBuffer>;
  /** From 0 (the grid before) to 1 (this grid). */
  blend = 1;
  private build: { center: Place; steps: Generator<void, void> } | null = null;
  private readonly spareValues: Float32Array<ArrayBuffer>;
  private readonly spareBefore: Float32Array<ArrayBuffer>;

  constructor(readonly terrain: Terrain, readonly segments = 384, private paint: Paint = (_x, _z, _height, out) => out) {
    const extent = terrain.extent + MARGIN;
    let r = 0;
    while (r < extent) {
      r = Math.min(extent, r + Math.max(2, r * 0.016));
      this.radii.push(r);
    }
    const size = this.radii.length * segments * VALUES;
    [this.values, this.before, this.spareValues, this.spareBefore] = [0, 1, 2, 3].map(() => new Float32Array(size)) as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
    for (const _ of this.fill(this.center, this.values, null));
    this.before.set(this.values);
  }

  /** The position of a vertex relative to the center. */
  point(ring: number, segment: number): [number, number] {
    const angle = (segment / this.segments) * Math.PI * 2;
    const r = this.radii[ring]!;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  }

  /** Calculates one ring in each step. `before` gets the values of the present grid at the same places. */
  private *fill(center: Place, values: Float32Array, before: Float32Array | null): Generator<void, void> {
    const { radii, segments, terrain } = this;
    const color = new Color();
    for (let i = 0; i < radii.length; i++) {
      for (let j = 0; j < segments; j++) {
        const [px, pz] = this.point(i, j);
        const x = center.x + px;
        const z = center.z + pz;
        const height = terrain.relief(x, z);
        this.paint(x, z, height, color);
        const n = (i * segments + j) * VALUES;
        values[n] = height;
        values[n + 1] = color.r;
        values[n + 2] = color.g;
        values[n + 3] = color.b;
      }
      yield;
    }
    for (let i = 0; i < radii.length; i++) {
      for (let j = 0; j < segments; j++) this.setNormal(values, i, j);
      yield;
    }
    if (!before) return;
    for (let i = 0; i < radii.length; i++) {
      for (let j = 0; j < segments; j++) {
        const [px, pz] = this.point(i, j);
        const n = (i * segments + j) * VALUES;
        if (!this.sample(center.x + px, center.z + pz, before, n)) before.set(values.subarray(n, n + VALUES), n);
      }
      yield;
    }
  }

  private setNormal(values: Float32Array, i: number, j: number) {
    const { radii, segments } = this;
    const at = (ring: number, segment: number): [number, number, number] => {
      const s = (segment + segments) % segments;
      const [x, z] = this.point(ring, s);
      return [x, values[(ring * segments + s) * VALUES]!, z];
    };
    const [a, b, c, d] = i === 0
      ? [at(1, segments / 2), at(1, 0), at(1, (segments * 3) / 4), at(1, segments / 4)]
      : [at(i - 1, j), at(Math.min(radii.length - 1, i + 1), j), at(i, j - 1), at(i, j + 1)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]] as const;
    const nx = v[1] * u[2] - v[2] * u[1];
    const ny = v[2] * u[0] - v[0] * u[2];
    const nz = v[0] * u[1] - v[1] * u[0];
    const length = Math.hypot(nx, ny, nz) || 1;
    const n = (i * segments + j) * VALUES;
    values[n + 4] = nx / length;
    values[n + 5] = nz / length;
  }

  /** Starts to calculate the ground around a new center. */
  move(center: Place): void {
    if (this.build || this.blend < 1 || (center.x === this.center.x && center.z === this.center.z)) return;
    this.build = { center, steps: this.fill(center, this.spareValues, this.spareBefore) };
  }

  /** Continues the calculation for at most `budget` ms. It returns true when `commit` can use the result. */
  work(budget: number): boolean {
    if (!this.build) return false;
    const end = performance.now() + budget;
    do if (this.build.steps.next().done) return true;
    while (performance.now() < end);
    return false;
  }

  /** Gives the grid its new center. The height at a map position changes gradually after that. */
  commit(): void {
    if (!this.build) return;
    this.center = this.build.center;
    this.build = null;
    this.values.set(this.spareValues);
    this.before.set(this.spareBefore);
    this.blend = 0;
  }

  /** Continues the gradual change to the present grid. */
  advance(dt: number): void {
    this.blend = Math.min(1, this.blend + dt / BLEND_SECONDS);
  }

  /** Calculates the ground around a new center at once, without a gradual change. */
  jump(center: Place): void {
    this.build = null;
    this.center = center;
    for (const _ of this.fill(center, this.values, null));
    this.before.set(this.values);
    this.blend = 1;
  }

  /** The three vertices around a point, and their weights. `null` outside of the grid. */
  private locate(x: number, z: number): { n: [number, number, number]; w: [number, number, number] } | null {
    const { radii, segments } = this;
    const r = Math.hypot(x, z);
    if (r >= radii[radii.length - 1]!) return null;
    let low = 0;
    let high = radii.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (radii[mid]! <= r) low = mid;
      else high = mid;
    }
    const turn = ((Math.atan2(z, x) / (Math.PI * 2)) + 1) % 1;
    const j = Math.floor(turn * segments) % segments;
    const k = (j + 1) % segments;
    const a = this.point(low, j);
    const b = this.point(low, k);
    const c = this.point(low + 1, j);
    const d = this.point(low + 1, k);
    const beyond = (x - c[0]) * (b[1] - c[1]) - (z - c[1]) * (b[0] - c[0]);
    const inner = (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0]);
    const [na, nb, nc, nd] = [low * segments + j, low * segments + k, (low + 1) * segments + j, (low + 1) * segments + k];
    if (low > 0 && beyond * inner >= 0) return { n: [na, nb, nc], w: weights(x, z, a, b, c) };
    return { n: [nc, nb, nd], w: weights(x, z, c, b, d) };
  }

  /** Writes the present values at a map position to `out`. It returns false outside of the grid. */
  private sample(x: number, z: number, out: Float32Array, offset: number): boolean {
    const found = this.locate(x - this.center.x, z - this.center.z);
    if (!found) return false;
    for (let v = 0; v < VALUES; v++) out[offset + v] = this.mixed(found, v);
    return true;
  }

  private mixed({ n, w }: NonNullable<ReturnType<TerrainGrid['locate']>>, value: number): number {
    const { values, before, blend } = this;
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      const at = n[i]! * VALUES + value;
      sum += w[i]! * (before[at]! + (values[at]! - before[at]!) * blend);
    }
    return sum;
  }

  /** The height of the visible triangle at a map position, above the plane that touches the center. */
  height(x: number, z: number): number {
    const { terrain, center } = this;
    const dx = x - center.x;
    const dz = z - center.z;
    const found = this.locate(dx, dz);
    if (!found) return terrain.relief(x, z) - terrain.curve(dx, dz);
    let curve = 0;
    for (let i = 0; i < 3; i++) curve += found.w[i]! * terrain.curve(this.radii[Math.floor(found.n[i]! / this.segments)]!, 0);
    return this.mixed(found, 0) - curve;
  }
}

function weights(x: number, z: number, a: [number, number], b: [number, number], c: [number, number]): [number, number, number] {
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(det) < 1e-9) return [1, 0, 0];
  const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / det;
  const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / det;
  return [u, v, 1 - u - v];
}
