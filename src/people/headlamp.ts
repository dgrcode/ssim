import { Matrix4, Vector3 } from 'three';
import { max, normalize, smoothstep, uniform } from 'three/tsl';
import type { Node } from 'three/webgpu';

/** The headlights of the quad. They light only the ground and the rocks, so they need no scene light. */
export const headlamp = {
  /** 0 when the light is off. */
  power: uniform(0),
  /** The position and the unit direction in the site frame. */
  position: uniform(new Vector3()),
  direction: uniform(new Vector3(0, 0, -1)),
};

/** The light that a surface point receives, for a position and a unit normal in the site frame. */
export function headlight(point: Node<'vec3'>, normal: Node<'vec3'>): Node<'float'> {
  const ray = point.sub(headlamp.position);
  const distance = max(ray.length(), 0.4);
  const toLamp = normalize(ray).negate();
  const beam = toLamp.negate().dot(headlamp.direction);
  const cone = smoothstep(0.8, 0.97, beam).mul(0.85).add(smoothstep(0.55, 0.9, beam).mul(0.15));
  return headlamp.power.mul(cone).mul(max(normal.dot(toLamp), 0).mul(0.8).add(0.2)).div(distance.mul(distance).mul(0.05).add(1));
}

/** Points the light along the front of a vehicle. `place` is from the vehicle to the site frame. */
export function aimHeadlamp(place: Matrix4, lamp: Vector3, power: number): void {
  headlamp.power.value = power;
  headlamp.position.value.copy(lamp).applyMatrix4(place);
  headlamp.direction.value.set(0, -0.13, -1).normalize().transformDirection(place);
}
