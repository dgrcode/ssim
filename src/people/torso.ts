import { Vector3 } from 'three';
import type { Dims } from './dims';
import { curve, lerp, smoothstep } from './sculpt';

/** The surface of the torso. Heights and points are relative to the chest bone in its rest position. */
export interface Torso {
  /** The point at the angle `a` (0 is +X, and -π/2 is the front), moved outward by `lift`. */
  point(a: number, y: number, lift?: number): Vector3;
  /** The point with the coordinates `x` and `y` on the front (`side` -1) or on the back (`side` 1). */
  face(side: -1 | 1, x: number, y: number, lift?: number): Vector3;
  top: number;
  bottom: number;
}

export function torsoOf(d: Dims, female: boolean): Torso {
  const { torsoWidth: w, limb: r, chest: c, spine: s, neck } = d;
  const hips = -s;
  const collar = (d.head * 0.8) / w;
  const profile: [number, number][] = [
    [hips - r * 1.6, 0.02], [hips - r * 1.35, 0.34], [hips + r * 0.75, female ? 1.03 : 0.98], [-s * 0.5, female ? 0.9 : 0.88],
    [-s * 0.05, female ? 0.72 : 0.79], [c * 0.4, female ? 0.92 : 0.98], [c * 0.58, female ? 0.96 : 1], [c * 0.76, 0.9], [c * 0.88, 0.75], [c * 0.96, 0.62], [c + neck * 0.2, Math.max(0.52, collar * 0.98)], [c + neck * 0.8, collar],
  ];
  const flat = d.torsoDepth / w;
  const radii = (y: number) => {
    const half = curve(profile, y) * w;
    return [half, half * lerp(flat, 1, smoothstep(c * 0.8, c + neck * 0.4, y))] as const;
  };
  const bump = (y: number, at: number, size: number) => Math.exp(-(((y - at) / size) ** 2));
  const muscle = (y: number, sin: number) => (sin > 0 ? r * 0.26 * bump(y, hips - r * 0.1, r * 0.8) * sin * sin : r * 0.12 * bump(y, c * 0.6, c * 0.22) * sin * sin);
  return {
    top: c + neck * 0.8,
    bottom: hips - r * 1.6,
    point(a, y, lift = 0) {
      const [rx, rz] = radii(y);
      const [cos, sin] = [Math.cos(a), Math.sin(a)];
      return new Vector3(cos * (rx + lift), y, sin * (rz + lift + muscle(y, sin)));
    },
    face(side, x, y, lift = 0) {
      const [rx] = radii(y);
      return this.point(side * Math.acos(Math.max(-1, Math.min(1, x / (rx + lift)))), y, lift);
    },
  };
}
