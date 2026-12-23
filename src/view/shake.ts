/** The camera shake of the engines. */

/** The distance in m at which the shake has half of its strength. */
const HALF_DISTANCE = 300;
/** The largest turn of the camera, in rad, at the field of view `REFERENCE_FOV`. */
const MAX_ANGLE = 0.006;
const REFERENCE_FOV = 55;

/** Returns the shake strength from 0 to 1 for an engine output and a distance in m from the engines. */
export function shakeStrength(throttle: number, distance: number): number {
  return Math.max(0, Math.min(1, throttle)) / (1 + (distance / HALF_DISTANCE) ** 2);
}

/** Returns the turn of the camera in rad for a time in s. A narrow lens gets a smaller turn. */
export function shakeAngles(time: number, strength: number, fov: number): { pitch: number; yaw: number } {
  const scale = MAX_ANGLE * strength * (fov / REFERENCE_FOV);
  return {
    pitch: scale * (0.6 * Math.sin(time * 71) + 0.4 * Math.sin(time * 113 + 1.3)),
    yaw: scale * 0.7 * (0.6 * Math.sin(time * 83 + 2.1) + 0.4 * Math.sin(time * 131)),
  };
}
