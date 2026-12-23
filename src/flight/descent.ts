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
}

export function planDescent(
  position: Vector3,
  velocity: Vector3,
  landing: Vector3,
  mainTime: (distanceAngle: number, angularSpeed: number) => number,
  terminalHeight: number,
  terminalSpeed: number,
): Descent {
  const radius = landing.length();
  const start = position.clone().normalize();
  const target = landing.clone().normalize();
  const axis = new Vector3().crossVectors(target, start);
  const angle = Math.atan2(axis.length(), target.dot(start));
  const rate = new Vector3().crossVectors(start, velocity).divideScalar(position.length());
  const main = mainTime(angle, rate.length());
  const terminalTime = (2 * terminalHeight) / terminalSpeed;
  return {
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
  if (t >= d.mainTime) {
    const left = 1 - Math.min(1, (t - d.mainTime) / d.terminalTime);
    height = d.terminalHeight * left * left;
  } else {
    const x = Math.max(0, t) / d.mainTime;
    const terminalSpeed = (2 * d.terminalHeight) / d.terminalTime;
    height = hermite(x, d.height, d.climbRate * d.mainTime, d.terminalHeight, -terminalSpeed * d.mainTime);
    const offset = d.offset.clone().multiplyScalar(hermite(x, 1, 0, 0, 0))
      .addScaledVector(d.rate, d.mainTime * hermite(x, 0, 1, 0, 0));
    const angle = offset.length();
    if (angle > 1e-12) direction.copy(rotated(direction, offset.divideScalar(angle), angle));
  }
  return direction.multiplyScalar(d.radius + height);
}
