/** The soft cloud shapes that the camera sees around it inside the clouds of a planet. */
import type { Data3DTexture } from 'three';
import { dot, float, mix, smoothstep, texture3D, vec3 } from 'three/tsl';
import { DETAIL_PERIOD, type BodyFrame } from './globe';
import type { Float, Vec3 } from './shading';

/** One shell of clouds around the camera, at `distance` m. `period` is the period in m of its noise. `opacity` is the part that a full cloud hides. */
interface Bank {
  distance: number;
  period: number;
  opacity: number;
  /** How much of the color behind the bank stays in the color of the bank, from 0 to 1. */
  faded: number;
}

/** The far bank comes first. Each period divides `DETAIL_PERIOD`. */
export const CLOUD_BANKS: readonly Bank[] = [
  { distance: 14000, period: DETAIL_PERIOD, opacity: 0.85, faded: 0.45 },
  { distance: 5000, period: DETAIL_PERIOD / 4, opacity: 0.75, faded: 0.2 },
  { distance: 1600, period: DETAIL_PERIOD / 8, opacity: 0.5, faded: 0 },
];

/** How much flatter than round the clouds are. */
const FLAT = 2.2;

/**
 * Draws the cloud banks in front of `behind`. `direction` is a unit vector in the body-fixed frame, and `altitude`
 * is the altitude of the camera in m. A cloud has the color `bright` where there is less cloud above it, and `dark` elsewhere.
 * `shell` is the altitude in m of the sphere for which `frame` gives its `detailOffset`.
 */
export function cloudBanks(noise: Data3DTexture, frame: BodyFrame, altitude: Float, direction: Vec3, behind: Vec3, bright: Vec3, dark: Vec3, shell = 0): Vec3 {
  const up = frame.nadir;
  const rise = dot(direction, up);
  const eye = frame.detailOffset.add(up.mul(altitude.mul(FLAT).sub(shell)));
  const ray = direction.add(up.mul(rise.mul(FLAT - 1)));
  let color: Vec3 = behind;
  for (const { distance, period, opacity, faded } of CLOUD_BANKS) {
    const place = eye.add(ray.mul(distance)).div(period).toVar();
    const large = texture3D(noise, place).level(float(0)).toVar();
    // The warp hides the grid of the noise texture.
    const warped = place.mul(4).add(large.rgb.mul(0.4)).toVar();
    const fine = texture3D(noise, warped).level(float(0)).a.sub(0.5).mul(0.45);
    const here = large.a.sub(0.5).add(fine).toVar();
    const above = texture3D(noise, place.add(up.mul(1 / 20))).level(float(0)).a.sub(0.5).add(fine);
    const top = smoothstep(-0.12, 0.12, here.sub(above));
    const cloud = mix(mix(dark, bright, top), behind, faded);
    color = mix(color, cloud, smoothstep(-0.08, 0.22, here).mul(opacity));
  }
  return vec3(color);
}
