import { Quaternion, Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { hermite, hermiteIntegral, lookOrientation, rotated, smoothstep } from './math';
import { bodyOrientation, orbitRate, spinVector } from './world';

/** Reference ascent: time in s, altitude, climb rate, surface speed, acceleration, pitch from vertical in degrees. */
type Keys = readonly (readonly [number, number, number, number, number, number])[];

const KEYS: Keys = [
  [0, 0, 0, 0, 0, 0],
  [10, 220, 44, 0, 0, 0],
  [30, 2000, 135, 60, 5, 8],
  [60, 9000, 330, 270, 9, 28],
  [100, 28000, 620, 800, 17, 50],
  [150, 65000, 800, 2100, 22, 64],
  [220, 112000, 560, 3100, 14, 73],
  [320, 165000, 400, 4600, 16, 81],
  [420, 194000, 170, 6200, 16, 86],
  [500, 200000, 0, 7380, 14, 90],
];

/**
 * The ascent through the dense air of Venus: a climb at a dynamic pressure near 57 kPa up to the clouds, and then the turn to the orbit.
 * The speed in the dense air stays low, because the dynamic pressure increases with the square of the speed.
 */
const VENUS_KEYS: Keys = [
  [0, 0, 0, 0, 0, 0],
  [16, 270, 40, 0, 0, 0],
  [122, 5000, 47, 0, 0, 0],
  [222, 10000, 52.5, 0, 0, 0],
  [307, 15000, 62, 0, 0, 0],
  [381, 20000, 72, 0, 0, 0],
  [443, 25000, 86, 0, 0, 0],
  [495, 30000, 103, 0, 0, 0],
  [537, 35000, 126, 0, 0, 0],
  [572, 40000, 155, 0, 0, 0],
  [620, 50000, 240, 60, 3, 12],
  [656, 61000, 360, 270, 9, 32],
  [690, 76000, 540, 1000, 19, 52],
  [730, 106000, 880, 2100, 30, 66],
  [808, 183000, 1080, 4500, 32, 80],
  [900, 250000, 0, 7150, 22, 90],
];

/** Each body uses the Earth ascent, unless it has an entry here. */
const PROFILES: Partial<Record<BodyId, Keys>> = { venus: VENUS_KEYS };
const profileOf = (body: BodyId) => PROFILES[body] ?? KEYS;

export interface AscentPlan {
  body: BodyId;
  /** Game time at lift-off. */
  start: number;
  /** Position of the engine end at lift-off, relative to the body center, in the world frame. */
  origin: Vector3;
  /** East at lift-off. */
  east: Vector3;
  /** Orientation of the vehicle at lift-off. */
  upright: Quaternion;
  duration: number;
  altitude: number;
  groundSpeed: number;
  orbitSpeed: number;
}

export function planAscent(ctx: GameContext, body: BodyId, origin: Vector3, upright: Quaternion, altitude: number): AscentPlan {
  const data = ctx.bodies[body];
  const east = new Vector3(1, 0, 0).applyQuaternion(upright);
  return {
    body, origin: origin.clone(), east, upright: upright.clone(), start: ctx.state.time,
    duration: profileOf(body).at(-1)![0] * (altitude < 150000 ? 0.85 : 1),
    altitude,
    groundSpeed: new Vector3().crossVectors(spinVector(ctx, body), origin).dot(east),
    orbitSpeed: orbitRate(data, data.radius + altitude) * (data.radius + altitude),
  };
}

/** Altitude gain, surface-relative speed, distance downrange, and pitch at `t` seconds after lift-off. */
export function ascentProfile(plan: AscentPlan, t: number) {
  const keys = profileOf(plan.body);
  const [duration, finalAltitude, , finalSpeed] = keys.at(-1)!;
  const timeScale = plan.duration / duration;
  const heightScale = plan.altitude / finalAltitude;
  const speedScale = (plan.orbitSpeed - plan.groundSpeed) / finalSpeed;
  const u = Math.max(0, t / timeScale);
  let distance = 0;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!;
    const b = keys[i]!;
    const span = b[0] - a[0];
    if (u < b[0]) {
      const x = (u - a[0]) / span;
      return {
        height: hermite(x, a[1], a[2] * span, b[1], b[2] * span) * heightScale,
        speed: hermite(x, a[3], a[4] * span, b[3], b[4] * span) * speedScale,
        distance: (distance + span * hermiteIntegral(x, a[3], a[4] * span, b[3], b[4] * span)) * speedScale * timeScale,
        pitch: ((a[5] + (b[5] - a[5]) * smoothstep(x)) * Math.PI) / 180,
      };
    }
    distance += span * hermiteIntegral(1, a[3], a[4] * span, b[3], b[4] * span);
  }
  return {
    height: plan.altitude,
    speed: finalSpeed * speedScale,
    distance: (distance + (u - duration) * finalSpeed) * speedScale * timeScale,
    pitch: Math.PI / 2,
  };
}

/** Position relative to the body center in the world frame. It starts on the rotating ground and ends in a circular orbit. */
export function ascentPosition(ctx: GameContext, plan: AscentPlan, t: number): Vector3 {
  const { height, distance } = ascentProfile(plan, t);
  const up = plan.origin.clone().normalize();
  const normal = new Vector3().crossVectors(up, plan.east).normalize();
  const radius = plan.origin.length() + height;
  const orbitRadius = ctx.bodies[plan.body].radius + plan.altitude;
  const finalRadius = plan.origin.length() + plan.altitude;
  const inertial = rotated(up, normal, (plan.groundSpeed * t + distance) / orbitRadius)
    .multiplyScalar(radius * (1 + (orbitRadius / finalRadius - 1) * smoothstep(t / plan.duration)));
  if (t > 90) return inertial;

  const turn = bodyOrientation(ctx, plan.body, plan.start + t).multiply(bodyOrientation(ctx, plan.body, plan.start).invert());
  const local = rotated(up, normal, distance / orbitRadius).applyQuaternion(turn).multiplyScalar(radius);
  return local.lerp(inertial, smoothstep((t - 20) / 70));
}

export function ascentOrientation(plan: AscentPlan, position: Vector3, t: number): Quaternion {
  const { pitch } = ascentProfile(plan, t);
  const up = position.clone().normalize();
  const normal = new Vector3().crossVectors(plan.origin, plan.east).normalize();
  const forward = new Vector3().crossVectors(normal, up);
  const nose = up.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(forward, Math.sin(pitch));
  return lookOrientation(nose, new Vector3(0, 0, 1).applyQuaternion(plan.upright));
}
