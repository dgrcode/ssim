/** The movement of a person who gets on the quad. In the opposite direction of time, the person gets off. Positions are in the quad frame. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Dims } from './dims';
import { armRest, type Reach } from './pose';
import type { Fit } from './quad-model';

const UP = new Vector3(0, 1, 0);
export const MOUNT_SECONDS = 2.2;
export const DISMOUNT_SECONDS = 2;
/** The place next to the quad where the movement starts, in m from the middle. */
export const STAND_X = 1.22;
/** The height of the ankle above the ground, when the foot goes over the seat. */
const OVER_SEAT = 1.0;
/** The parts of the movement when a foot arrives. In the opposite direction, the foot leaves at the same time. */
export const PLANTS = { step: 0.2, board: 0.4 };

/** The place of the foot that carries the body before the step on the foot board. */
export const STEP = { x: 0.7, z: 0.16 };

export interface Stand {
  /** -1 for the left side of the quad, and 1 for the right side. */
  side: -1 | 1;
  x: number;
  z: number;
  /** The angle in rad from the front of the quad to the front of the person. */
  yaw: number;
}

export interface MountFrame {
  /** The origin of the person. */
  origin: Vector3;
  yaw: number;
  /** From 0 (upright) to 1 (tilted with the quad). */
  tilt: number;
  reach: Reach;
}

type Key = readonly [time: number, value: number];

/** A smooth curve through the keys. It does not go past a key, so equal keys keep a foot still. */
function curve(keys: readonly Key[], t: number): number {
  const last = keys.length - 1;
  if (t <= keys[0]![0]) return keys[0]![1];
  if (t >= keys[last]![0]) return keys[last]![1];
  const i = keys.findIndex((key) => key[0] > t) - 1;
  const width = (j: number) => keys[j + 1]![0] - keys[j]![0];
  const rise = (j: number) => (keys[j + 1]![1] - keys[j]![1]) / width(j);
  const tangent = (j: number) => {
    if (j === 0 || j === last) return 0;
    const [a, b] = [rise(j - 1), rise(j)];
    if (a * b <= 0) return 0;
    const [wa, wb] = [2 * width(j) + width(j - 1), width(j) + 2 * width(j - 1)];
    return (wa + wb) / (wa / a + wb / b);
  };
  const h = width(i);
  const u = (t - keys[i]![0]) / h;
  const [p, q] = [keys[i]![1], keys[i + 1]![1]];
  return p + (q - p) * u * u * (3 - 2 * u) + h * (tangent(i) * u * (1 - u) ** 2 - tangent(i + 1) * u * u * (1 - u));
}

type Point = readonly [time: number, x: number, y: number, z: number];

const path = (points: readonly Point[], t: number) =>
  new Vector3(...([1, 2, 3] as const).map((axis) => curve(points.map((point) => [point[0], point[axis]] as const), t)));

const smooth = (from: number, to: number, t: number) => {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
};

/**
 * The body at the part `t` (0 to 1) of the movement from `stand` to the seat.
 * `floor` gives the height of the ground. `turn` is the angle of the handlebar.
 * `upright` turns a direction of an upright person, who looks along the quad, into the quad frame.
 */
export function mountFrame(dims: Dims, fit: Fit, stand: Stand, t: number, floor: (x: number, z: number) => number, turn: number, upright = new Quaternion()): MountFrame {
  const { side: s } = stand;
  const seat = fit.origin.y + dims.hipY;
  const sole = (x: number, z: number) => floor(x, z) + dims.ankle;
  const board = fit.foot;
  const [stepX, stepZ] = [s * STEP.x, STEP.z];

  const away = Math.atan2(Math.sin(stand.yaw), Math.cos(stand.yaw));
  const yaw = curve([[0, away], [PLANTS.step, s * 0.85], [PLANTS.board, s * 0.7], [0.72, s * 0.12], [1, 0]], t);

  const standing = floor(stand.x, stand.z) + dims.hipY;
  const stepped = floor(stepX, stepZ) + dims.hipY;
  const leg = (dims.thigh + dims.shin) * 0.97;
  const high = Math.min(board.y + Math.sqrt(leg ** 2 - (fit.origin.z + 0.03 - board.z) ** 2), seat + 0.34);
  const hips = path([
    [0, stand.x, standing, stand.z],
    [PLANTS.step, s * 0.96, stepped - dims.hipY * 0.08, 0.1],
    [PLANTS.board, s * 0.62, stepped - dims.hipY * 0.03, 0.16],
    [0.62, s * 0.2, high, fit.origin.z + 0.03],
    [0.76, s * 0.05, Math.max(high - 0.03, seat + 0.05), fit.origin.z + 0.03],
    [1, 0, seat, fit.origin.z],
  ], t);

  const beside = (sign: number) => ({ x: stand.x + Math.cos(away) * sign * dims.hip, z: stand.z - Math.sin(away) * sign * dims.hip });
  const near = beside(s);
  const far = beside(-s);
  const nearFoot = path([
    [0, near.x, sole(near.x, near.z), near.z],
    [PLANTS.step - 0.04, near.x, sole(near.x, near.z), near.z],
    [0.31, s * 0.62, board.y + 0.09, board.z - 0.02],
    [PLANTS.board, s * board.x, board.y, board.z],
    [1, s * board.x, board.y, board.z],
  ], t);
  const farFoot = path([
    [0, far.x, sole(far.x, far.z), far.z],
    [PLANTS.step / 2, (far.x + stepX) / 2, Math.max(sole(far.x, far.z), sole(stepX, stepZ)) + 0.07, (far.z + stepZ) / 2],
    [PLANTS.step, stepX, sole(stepX, stepZ), stepZ],
    [PLANTS.board, stepX, sole(stepX, stepZ), stepZ],
    [0.52, s * 0.36, 0.58, 0.18],
    [0.68, 0, OVER_SEAT, -0.03],
    [0.8, -s * 0.27, 0.76, -0.06],
    [0.92, -s * board.x, board.y, board.z],
    [1, -s * board.x, board.y, board.z],
  ], t);

  const tilt = smooth(PLANTS.board, 0.95, t);
  const lean = curve([[0, 0.03], [PLANTS.board, 0.26], [0.65, 0.3], [1, fit.lean]], t);
  const body = upright.clone().slerp(new Quaternion(), tilt).multiply(new Quaternion().setFromAxisAngle(UP, yaw));
  const origin = hips.addScaledVector(UP.clone().applyQuaternion(body), -dims.hipY);
  const toBody = new Matrix4().compose(origin, body, new Vector3(1, 1, 1)).invert();

  const grip = (sign: number) => new Vector3(sign * fit.grip, 0, 0.02).applyAxisAngle(UP, turn).add(fit.bar).applyMatrix4(toBody);
  const hand = (sign: -1 | 1) => {
    const hold = sign === s ? smooth(0.1, PLANTS.board - 0.02, t) : smooth(0.5, 0.86, t);
    const point = armRest(dims, sign, lean).lerp(grip(sign), hold);
    point.y += Math.sin(hold * Math.PI) * 0.07;
    return point;
  };
  const foot = (sign: -1 | 1) => (sign === s ? nearFoot : farFoot).clone().applyMatrix4(toBody);
  return { origin, yaw, tilt, reach: { hands: [hand(-1), hand(1)], feet: [foot(-1), foot(1)], lean } };
}
