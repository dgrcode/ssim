import { Quaternion, Vector3 } from 'three';

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const smoothstep = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** The cubic Hermite value at `x` from 0 to 1. The slopes `m0` and `m1` are per unit of `x`. */
export function hermite(x: number, p0: number, m0: number, p1: number, m1: number): number {
  const x2 = x * x;
  const x3 = x2 * x;
  return p0 * (2 * x3 - 3 * x2 + 1) + m0 * (x3 - 2 * x2 + x) + p1 * (3 * x2 - 2 * x3) + m1 * (x3 - x2);
}

/** The integral of `hermite` from 0 to `x`. */
export function hermiteIntegral(x: number, p0: number, m0: number, p1: number, m1: number): number {
  const x2 = x * x;
  const x3 = x2 * x;
  const x4 = x3 * x;
  return p0 * (x4 / 2 - x3 + x) + m0 * (x4 / 4 - (2 * x3) / 3 + x2 / 2) + p1 * (x3 - x4 / 2) + m1 * (x4 / 4 - x3 / 3);
}

/** A rotated copy of `v` around the unit `axis`. */
export const rotated = (v: Vector3, axis: Vector3, angle: number) => v.clone().applyAxisAngle(axis, angle);

/** A unit vector that is perpendicular to the unit vector `v`, as near to `hint` as possible. */
export function perpendicular(v: Vector3, hint: Vector3): Vector3 {
  const out = hint.clone().addScaledVector(v, -hint.dot(v));
  if (out.lengthSq() < 1e-8) out.set(1, 0, 0).addScaledVector(v, -v.x);
  if (out.lengthSq() < 1e-8) out.set(0, 0, 1).addScaledVector(v, -v.z);
  return out.normalize();
}

/** The orientation with local +Y along `nose` and local +Z as near to `belly` as possible. */
export function lookOrientation(nose: Vector3, belly: Vector3): Quaternion {
  const y = nose.clone().normalize();
  const first = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), y);
  const z = perpendicular(y, belly);
  const current = new Vector3(0, 0, 1).applyQuaternion(first);
  const angle = Math.atan2(new Vector3().crossVectors(current, z).dot(y), current.dot(z));
  return new Quaternion().setFromAxisAngle(y, angle).multiply(first);
}
