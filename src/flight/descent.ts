import { Vector3 } from 'three';
import { hermite, rotated } from './math';

/**
 * A guided flight to a point on the ground, in the body-fixed frame.
 * The main segment approaches the point. The terminal segment is a vertical descent with constant deceleration.
 */
export interface Descent {
  /** Distance from the body center to the landing point. */
  radius: number;
  /** Body-fixed unit direction of the landing point. */
  target: Vector3;
  /** Start height above the landing point, and start climb rate. */
  height: number;
  climbRate: number;
  /** Rotation vector from the target direction to the start direction. */
  offset: Vector3;
  /** Rotation vector per second at the start. */
  rate: Vector3;
  mainTime: number;
  terminalHeight: number;
  terminalTime: number;
  duration: number;
  /** The heights of the terminal segment at intervals of `FALL_STEP`, in place of the constant deceleration. */
  fall?: number[];
}

const FALL_STEP = 0.5;
/** The speed at touchdown in m/s, and the deceleration in m/s² before it. */
const TOUCHDOWN_SPEED = 1.5;
const TOUCHDOWN_DECELERATION = 2;

/** The heights from `top` to the ground. `speedAt` gives the highest speed at each height. */
function fallHeights(top: number, speedAt: (height: number) => number): number[] {
  const heights = [top];
  for (let height = top; height > 0; ) {
    const speed = Math.min(speedAt(height), Math.sqrt(TOUCHDOWN_SPEED ** 2 + 2 * TOUCHDOWN_DECELERATION * height));
    height = Math.max(0, height - speed * FALL_STEP);
    heights.push(height);
  }
  return heights;
}

export function planDescent(
  position: Vector3,
  velocity: Vector3,
  landing: Vector3,
  mainTime: (distanceAngle: number, angularSpeed: number) => number,
  terminalHeight: number,
  terminalSpeed: number,
  speedAt?: (height: number) => number,
): Descent {
  const radius = landing.length();
  const start = position.clone().normalize();
  const target = landing.clone().normalize();
  const axis = new Vector3().crossVectors(target, start);
  const angle = Math.atan2(axis.length(), target.dot(start));
  const rate = new Vector3().crossVectors(start, velocity).divideScalar(position.length());
  const main = mainTime(angle, rate.length());
  const fall = speedAt && fallHeights(terminalHeight, speedAt);
  const terminalTime = fall ? (fall.length - 1) * FALL_STEP : (2 * terminalHeight) / terminalSpeed;
  return {
    fall,
    radius, target,
    height: position.length() - radius,
    climbRate: velocity.dot(start),
    offset: axis.normalize().multiplyScalar(angle), rate,
    mainTime: main, terminalHeight, terminalTime, duration: main + terminalTime,
  };
}

/** The body-fixed position at `t` seconds after the start. */
export function descentPosition(d: Descent, t: number): Vector3 {
  const direction = d.target.clone();
  let height: number;
  if (t >= d.mainTime && d.fall) {
    const x = Math.min((t - d.mainTime) / FALL_STEP, d.fall.length - 1);
    const i = Math.min(Math.floor(x), d.fall.length - 2);
    height = d.fall[i]! + (d.fall[i + 1]! - d.fall[i]!) * (x - i);
  } else if (t >= d.mainTime) {
    const left = 1 - Math.min(1, (t - d.mainTime) / d.terminalTime);
    height = d.terminalHeight * left * left;
  } else {
    const x = Math.max(0, t) / d.mainTime;
    const terminalSpeed = d.fall ? (d.fall[0]! - d.fall[1]!) / FALL_STEP : (2 * d.terminalHeight) / d.terminalTime;
    height = hermite(x, d.height, d.climbRate * d.mainTime, d.terminalHeight, -terminalSpeed * d.mainTime);
    const offset = d.offset.clone().multiplyScalar(hermite(x, 1, 0, 0, 0))
      .addScaledVector(d.rate, d.mainTime * hermite(x, 0, 1, 0, 0));
    const angle = offset.length();
    if (angle > 1e-12) direction.copy(rotated(direction, offset.divideScalar(angle), angle));
  }
  return direction.multiplyScalar(d.radius + height);
}
