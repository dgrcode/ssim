import type { Terrain } from './terrain-height';

/**
 * A polar grid of the terrain around the site center. The mesh and the walking height use the same triangles.
 * Ring 0 is the center. The rings are 2 m apart near the center and farther apart with distance.
 */
export class TerrainGrid {
  readonly radii: number[] = [0];
  readonly segments: number;
  /** Heights by ring, then by segment. */
  readonly heights: Float32Array;

  constructor(readonly terrain: Terrain, segments = 384) {
    this.segments = segments;
    let r = 0;
    while (r < terrain.extent) {
      r = Math.min(terrain.extent, r + Math.max(2, r * 0.016));
      this.radii.push(r);
    }
    this.heights = new Float32Array(this.radii.length * segments);
    for (let i = 0; i < this.radii.length; i++) {
      for (let j = 0; j < segments; j++) {
        const [x, z] = this.point(i, j);
        this.heights[i * segments + j] = terrain.height(x, z);
      }
    }
  }

  point(ring: number, segment: number): [number, number] {
    const angle = (segment / this.segments) * Math.PI * 2;
    const r = this.radii[ring]!;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  }

  /** The height of the visible triangle at a point. */
  height(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const { radii, segments } = this;
    if (r >= this.terrain.extent) return this.terrain.height(x, z);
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
    const at = (ring: number, seg: number) => this.heights[ring * segments + seg]!;
    const beyond = (x - c[0]) * (b[1] - c[1]) - (z - c[1]) * (b[0] - c[0]);
    const inner = (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0]);
    if (low > 0 && beyond * inner >= 0) return interpolate(x, z, a, b, c, at(low, j), at(low, k), at(low + 1, j));
    return interpolate(x, z, c, b, d, at(low + 1, j), at(low, k), at(low + 1, k));
  }
}

function interpolate(x: number, z: number, a: [number, number], b: [number, number], c: [number, number], ha: number, hb: number, hc: number): number {
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(det) < 1e-9) return ha;
  const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / det;
  const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / det;
  return u * ha + v * hb + (1 - u - v) * hc;
}
