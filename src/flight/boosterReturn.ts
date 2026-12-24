import { Quaternion, Vector3 } from 'three';
import type { BodyData } from '../core/types';
import { sampleAtmosphere } from './atmosphere';
import { descentPosition, planDescent } from './descent';
import { clamp, hermite, lookOrientation, rotated, smoothstep } from './math';

/** The time in s from the separation to the start of the flip, and the duration of the flip. */
const FLIP_START = 1.2;
const FLIP_TIME = 12;
/** The time in s of the turn that points the engines down after the boostback burn. */
const TURN_TIME = 26;
const BURN_START = FLIP_START + FLIP_TIME - 0.6;
/** The horizontal acceleration in m/s² of the boostback burn, and the limits of its duration in s. */
const BOOSTBACK = 42;
const BURN_TIME = [35, 80] as const;
/** The vertical part of the boostback thrust, relative to the horizontal part. */
const LIFT = 0.1;
/** The largest change of speed in m/s for the boostback burn. */
const MAX_BOOSTBACK = 5500;
/** The speed in m/s at which the drag at sea level is equal to the weight. */
const FALL_SPEED = 170;
/** The deceleration in m/s² of the landing burn. */
const LANDING_DECELERATION = 16;
/** The highest altitude in m for the start of the landing burn. */
const LANDING_ALTITUDE = 6000;
/** Below this altitude in m, the drag also removes the horizontal speed. */
const ENTRY_ALTITUDE = 32_000;
const STEP = 0.25;

/** The start of a return, in the body-fixed frame. */
export interface ReturnStart {
  position: Vector3;
  velocity: Vector3;
  orientation: Quaternion;
}

/** The flight of the booster from the separation to the ground. Times are in s from the separation. Vectors are in the body-fixed frame. */
export interface BoosterReturn {
  duration: number;
  /** The start and the end of the boostback burn. */
  boostback: readonly [number, number];
  landingBurn: number;
  position(t: number): Vector3;
  orientation(t: number): Quaternion;
  /** The part of the full thrust, from 0 to 1. */
  throttle(t: number): number;
}

/** The progress from 0 to 1 of a motion that gains speed during `up` s, keeps it, and loses it during `down` s. */
export function ramped(t: number, length: number, up: number, down: number): number {
  const x = clamp(t, 0, length);
  const speed = 1 / (length - (up + down) / 2);
  if (x < up) return (speed * x * x) / (2 * up);
  if (x <= length - down) return speed * (x - up / 2);
  return 1 - (speed * (length - x) ** 2) / (2 * down);
}

type Path = Pick<BoosterReturn, 'duration' | 'boostback' | 'landingBurn' | 'position'>;

/** A path with a free fall, a boostback burn, drag, and a landing burn. `null` if the boostback burn must be too strong. */
function ballisticPath(start: ReturnStart, landing: Vector3, body: BodyData): Path | null {
  const ground = landing.length();
  const target = landing.clone().normalize();
  const direction = start.position.clone().normalize();
  const axis = new Vector3().crossVectors(target, direction);
  const offset = axis.clone().normalize().multiplyScalar(Math.atan2(axis.length(), target.dot(direction)));
  const rate = new Vector3().crossVectors(direction, start.velocity).divideScalar(start.position.length());

  let burnTime: number = BURN_TIME[1];
  let change = new Vector3();
  let heights: number[] = [];
  let climbs: number[] = [];
  let entry = 0;
  let duration = 0;
  const burnt = (t: number) => ramped(t - BURN_START, burnTime, 2, 1);
  const glide = (t: number) => 1 - smoothstep((t - entry) / (duration - entry));

  for (let pass = 0; pass < 12; pass++) {
    const lift = change.length() * ground * LIFT;
    let height = start.position.length() - ground;
    let climb = start.velocity.dot(direction);
    heights = [];
    climbs = [];
    entry = 0;
    for (let i = 0; ; i++) {
      const t = i * STEP;
      heights.push(height);
      climbs.push(climb);
      if (climb < 0 && height < ENTRY_ALTITUDE && !entry) entry = t;
      if (climb < 0 && height < LANDING_ALTITUDE && height <= climb ** 2 / (2 * LANDING_DECELERATION)) break;
      if (t > 1500) return null;
      const air = sampleAtmosphere(body, height)?.density ?? 0;
      const gravity = body.mu / (ground + height) ** 2;
      const drag = (9.81 * air * climb * Math.abs(climb)) / (body.atmosphere!.surfaceDensity * FALL_SPEED ** 2);
      const next = climb - (gravity + drag) * STEP + lift * (burnt(t + STEP) - burnt(t));
      height += ((climb + next) / 2) * STEP;
      climb = next;
    }
    duration = (heights.length - 1) * STEP + (2 * height) / -climb;

    let coast = 0;
    let effect = 0;
    for (let t = STEP / 2; t < duration; t += STEP) {
      coast += glide(t) * STEP;
      effect += glide(t) * burnt(t) * STEP;
    }
    change = offset.clone().addScaledVector(rate, coast).divideScalar(-effect);
    burnTime = (burnTime + clamp((change.length() * ground) / BOOSTBACK, ...BURN_TIME)) / 2;
  }
  if (change.length() * ground > MAX_BOOSTBACK) return null;

  const landingBurn = (heights.length - 1) * STEP;
  const offsets: Vector3[] = [offset.clone()];
  for (let i = 0; i * STEP < duration; i++) {
    const t = (i + 0.5) * STEP;
    offsets.push(offsets[i]!.clone().addScaledVector(rate, glide(t) * STEP).addScaledVector(change, glide(t) * burnt(t) * STEP));
  }
  const miss = offsets[offsets.length - 1]!.clone();

  return {
    duration, landingBurn,
    boostback: [BURN_START, BURN_START + burnTime],
    position(t) {
      const at = clamp(t, 0, duration);
      const i = Math.min(Math.floor(at / STEP), offsets.length - 2);
      const x = at / STEP - i;
      const turn = offsets[i]!.clone().lerp(offsets[i + 1]!, x).addScaledVector(miss, -smoothstep(at / duration));
      const j = Math.floor(at / STEP);
      const height = at >= landingBurn
        ? heights[heights.length - 1]! * ((duration - at) / (duration - landingBurn)) ** 2
        : hermite(x, heights[j]!, climbs[j]! * STEP, heights[j + 1]!, climbs[j + 1]! * STEP);
      const angle = turn.length();
      const out = angle > 1e-12 ? rotated(target, turn.divideScalar(angle), angle) : target.clone();
      return out.multiplyScalar(ground + height);
    },
  };
}

/** A smooth path for a separation that is too far away, or too fast, for `ballisticPath`. */
function guidedPath(start: ReturnStart, landing: Vector3, body: BodyData): Path {
  const descent = planDescent(start.position, start.velocity, landing, (angle) => clamp(270 + (angle * body.radius) / 5000, 270, 4000), 900, 90);
  return {
    duration: descent.duration, landingBurn: descent.duration - 30,
    boostback: [BURN_START, BURN_START + BURN_TIME[1]],
    position: (t) => descentPosition(descent, t),
  };
}

/** Plans the return to `landing`. `belly` is the direction of the local +Z axis on the ground. */
export function planReturn(start: ReturnStart, landing: Vector3, belly: Vector3, body: BodyData): BoosterReturn {
  const path = ballisticPath(start, landing, body) ?? guidedPath(start, landing, body);
  const { boostback, landingBurn, position } = path;

  const velocity = (t: number) => position(t + 0.5).sub(position(Math.max(t - 0.5, 0))).divideScalar(t < 0.5 ? t + 0.5 : 1);
  const up = position(boostback[0]).normalize();
  const back = landing.clone().sub(position(boostback[0]));
  const thrust = back.addScaledVector(up, -back.dot(up)).normalize().addScaledVector(up, LIFT).normalize();
  const nose = new Vector3(0, 1, 0).applyQuaternion(start.orientation);
  const flipAxis = new Vector3().crossVectors(nose, thrust).normalize();
  const flipAngle = nose.angleTo(thrust);

  function flipped(t: number): Quaternion {
    const angle = flipAngle * ramped(t - FLIP_START, FLIP_TIME, 3.2, 3.2);
    return new Quaternion().setFromAxisAngle(flipAxis, angle).multiply(start.orientation);
  }

  /** The engines point along the motion, with a limited tilt. */
  function falling(t: number): Quaternion {
    const out = position(t).normalize();
    const motion = velocity(Math.min(t, path.duration - 0.5));
    const sink = motion.dot(out);
    const side = motion.addScaledVector(out, -sink);
    const speed = side.length();
    const tilt = Math.min(0.45, speed / Math.max(Math.abs(sink), 60)) * (1 - smoothstep((t - landingBurn) / (path.duration - landingBurn) / 0.8));
    return lookOrientation(speed > 1e-3 ? out.addScaledVector(side, -tilt / speed) : out, belly);
  }

  return {
    ...path,
    orientation(t) {
      const turn = ramped(t - boostback[1] - 2, TURN_TIME, 6, 6);
      if (turn <= 0) return flipped(t);
      return turn >= 1 ? falling(t) : flipped(t).slerp(falling(t), turn);
    },
    throttle(t) {
      const boost = Math.min((t - boostback[0]) / 2, boostback[1] - t, 1);
      const land = Math.min((t - landingBurn) / 1.2, 1);
      return t < path.duration ? Math.max(0, 0.6 * boost, 0.6 * land) : 0;
    },
  };
}
