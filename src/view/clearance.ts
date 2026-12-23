import { Vector3 } from 'three';

/**
 * Moves a camera out of an upright cylinder, for example the hull of the ship.
 * The camera moves along the line to its target. All points are relative to the same origin.
 * `axis` is the unit direction of the cylinder, from `base`, with the length `height`.
 */
export function keepOutsideCylinder(camera: Vector3, target: Vector3, base: Vector3, axis: Vector3, radius: number, height: number): Vector3 {
  const radial = (point: Vector3) => point.clone().sub(base).projectOnPlane(axis);
  const along = camera.clone().sub(base).dot(axis);
  const from = radial(target);
  const to = radial(camera);
  const step = to.clone().sub(from);
  const a = step.lengthSq();
  const b = 2 * from.dot(step);
  const c = from.lengthSq() - radius * radius;
  if (c <= 0) {
    if (to.length() >= radius || along < 0 || along > height) return camera;
    const out = to.lengthSq() > 1e-9 ? to.clone() : from.clone();
    if (out.lengthSq() < 1e-9) out.set(1, 0, 0).projectOnPlane(axis);
    return camera.add(out.setLength(radius).sub(to));
  }
  const root = b * b - 4 * a * c;
  if (a === 0 || root <= 0) return camera;
  const t = (-b - Math.sqrt(root)) / (2 * a);
  if (t < 0 || t > 1) return camera;
  const hit = target.clone().lerp(camera, t);
  const level = hit.clone().sub(base).dot(axis);
  if (level < 0 || level > height) return camera;
  camera.copy(hit);
  return camera.addScaledVector(axis, Math.max(0, 2 - camera.distanceTo(target)));
}
