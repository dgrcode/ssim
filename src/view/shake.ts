/** The camera shake of the engines and of the wind. */
import { airFactor, windForce } from '../core/air';

/** The distance in m at which the shake has half of its strength. */
const HALF_DISTANCE = 300;
/** The largest turn of the camera, in rad, at the field of view `REFERENCE_FOV`. */
const MAX_ANGLE = 0.006;
const REFERENCE_FOV = 55;

/** Returns the shake strength from 0 to 1 outside the ship. The air carries it, so there is none in a vacuum. `distance` is in m from the engines. */
export function outsideShake(throttle: number, distance: number, density: number): number {
  return (Math.max(0, Math.min(1, throttle)) * airFactor(density)) / (1 + (distance / HALF_DISTANCE) ** 2);
}

/** Returns the shake strength from 0 to 1 in the cabin. The structure carries a small part of the engine vibration, also in a vacuum. The rest comes from the air. */
export function cabinShake(throttle: number, density: number, speed: number): number {
  return Math.max(0, Math.min(1, throttle)) * (0.08 + 0.3 * airFactor(density)) + 0.2 * windForce(density, speed);
}

/** Returns the turn of the camera in rad for a time in s. A narrow lens gets a smaller turn. */
export function shakeAngles(time: number, strength: number, fov: number): { pitch: number; yaw: number } {
  const scale = MAX_ANGLE * strength * (fov / REFERENCE_FOV);
  return {
    pitch: scale * (0.6 * Math.sin(time * 71) + 0.4 * Math.sin(time * 113 + 1.3)),
    yaw: scale * 0.7 * (0.6 * Math.sin(time * 83 + 2.1) + 0.4 * Math.sin(time * 131)),
  };
}
