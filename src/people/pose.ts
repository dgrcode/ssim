import { Vector3 } from 'three';
import { shoulderHeight, type Dims } from './dims';

export const BONE_NAMES = [
  'hips', 'spine', 'chest', 'head', 'lids',
  'shoulderL', 'elbowL', 'hipL', 'kneeL', 'ankleL',
  'shoulderR', 'elbowR', 'hipR', 'kneeR', 'ankleR',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

/** Euler angles of each bone, and the offset of the hips from their rest position in m. */
export interface Pose {
  angles: Record<BoneName, [number, number, number]>;
  /** Up. */
  lift: number;
  /** Backward. */
  shift: number;
}

/**
 * - `idle`, `walk`, `run`: on the ground. `hop` is the gait in low gravity.
 * - `air`: in a jump.
 * - `crawl`: a baby on the ground.
 * - `held`: a baby in the arms of a crew member.
 * - `fly`: with the jetpack. The body turns as a whole, and the head looks forward.
 * - `ride`: on the quad, or on the way to its seat. The limbs go to the points of `reach`.
 */
export type Motion = 'idle' | 'walk' | 'run' | 'hop' | 'air' | 'crawl' | 'held' | 'ride' | 'fly';

/** Points in the frame of the person that the limbs reach. The order is left, right. */
export interface Reach {
  /** The wrists. */
  hands: readonly [Vector3, Vector3];
  /** The ankles. */
  feet: readonly [Vector3, Vector3];
  /** The angle in rad that the trunk leans forward. */
  lean: number;
}

export interface PoseInput {
  motion: Motion;
  /** Gait phase in cycles. One cycle is two steps. */
  phase: number;
  /** Real seconds, for breathing and blinking. */
  time: number;
  /** Speed over the ground in m/s, for `walk`, `run`, and `hop`. */
  speed?: number;
  /** Vertical speed in m/s, for `air`. */
  climb?: number;
  /** True when the arms hold a baby. */
  carrying?: boolean;
  /** From 0 to 1: the weight of a greeting wave. */
  wave?: number;
  /** From 0 to 1: a bow to the ground with bent knees. */
  bow?: number;
  /** From 0 to 1: the bend of the knees after a jump. */
  crouch?: number;
  /** The angle in rad that the upper body leans forward. For `fly`, the angle that the whole body leans. */
  lean?: number;
  /** The height of the ground relative to the origin of the person, at a point forward and to the right in m. */
  floor?: (forward: number, right: number) => number;
  /** For `ride`. */
  reach?: Reach;
  /** The angle in rad of the handlebar, for `ride`. Positive values turn left. */
  turn?: number;
}

export function createPose(): Pose {
  const angles = Object.fromEntries(BONE_NAMES.map((n) => [n, [0, 0, 0]])) as Pose['angles'];
  return { angles, lift: 0, shift: 0 };
}

/** The distance in m that one gait cycle covers. */
export function cycleLength(motion: Motion, dims: Dims, speed: number): number {
  const leg = dims.hipY;
  if (motion === 'crawl') return leg * 1.1;
  if (motion === 'hop') return leg * (3.2 + Math.min(speed, 4) * 0.9);
  if (motion === 'run') return leg * (2.4 + Math.min(speed, 5) * 0.2);
  return leg * (1.3 + Math.min(speed, 2) * 0.35);
}

/**
 * Returns the foot that touches the ground between two gait phases: -1 is left, 1 is right, and 0 is none.
 * Forward, the left foot does this at 0.25 and the right foot at 0.75. Backward, a foot lands where its stance ends.
 */
export function footContact(before: number, after: number, stance = 0): -1 | 0 | 1 {
  const shift = after < before ? stance : 0;
  const count = (phase: number) => Math.floor((phase - shift) * 2 - 0.5);
  if (count(before) === count(after)) return 0;
  return Math.max(count(before), count(after)) % 2 ? 1 : -1;
}

/** Returns the eyelid closure from 0 to 1. */
export function blink(time: number): number {
  const t = (time % 3.7) / 0.16;
  return t < 1 ? Math.sin(t * Math.PI) : 0;
}

type Stride = 'walk' | 'run' | 'hop';

/** The shape of a gait. Lengths are in m and angles are in rad. */
interface Gait {
  cycle: number;
  /** The part of a cycle in which one foot is on the ground. */
  stance: number;
  /** The part of the stance path that is in front of the hips. */
  strike: number;
  heelPitch: number;
  toePitch: number;
  /** The height that a foot rises between two contacts. */
  clearance: number;
  /** The height that the body rises when no foot is on the ground. */
  bounce: number;
}

export function gaitOf(motion: Stride, dims: Dims, speed: number): Gait {
  const cycle = cycleLength(motion, dims, speed);
  if (motion === 'walk') return { cycle, stance: 0.6, strike: 0.42, heelPitch: 0.3, toePitch: -0.6, clearance: dims.hipY * 0.05, bounce: 0 };
  const stance = Math.min(0.4, ((dims.thigh + dims.shin) * 0.95) / cycle);
  if (motion === 'run') return { cycle, stance, strike: 0.42, heelPitch: 0.12, toePitch: -0.7, clearance: dims.hipY * 0.32, bounce: dims.hipY * 0.06 };
  return { cycle, stance, strike: 0.45, heelPitch: 0.1, toePitch: -0.55, clearance: dims.hipY * 0.14, bounce: dims.hipY * 0.13 };
}

/** The position of the ankle relative to the point below the hips, and the pitch of the foot. */
export interface FootTarget {
  forward: number;
  height: number;
  pitch: number;
}

const toeOf = (dims: Dims) => dims.limb * 2.3;
const heelOf = (dims: Dims) => dims.limb;

/** The path of one foot on flat ground. `u` is the part of its cycle after the heel touches the ground. */
export function footPath(dims: Dims, gait: Gait, u: number): FootTarget {
  const { stance, strike, heelPitch, toePitch } = gait;
  const onGround = Math.min(1, u / stance);
  const swing = Math.max(0, (u - stance) / (1 - stance));
  const ease = swing * swing * (3 - 2 * swing);
  let pitch = heelPitch * Math.max(0, 1 - onGround / 0.16) + toePitch * Math.max(0, (onGround - 0.55) / 0.45) ** 1.5;
  if (swing > 0) pitch = toePitch + (heelPitch - toePitch) * Math.min(1, swing * 1.35) ** 0.8;
  const pivot = pitch < 0 ? toeOf(dims) : -heelOf(dims);
  return {
    forward: gait.cycle * stance * (strike - onGround + ease) + pivot - pivot * Math.cos(pitch) - dims.ankle * Math.sin(pitch),
    height: dims.ankle * Math.cos(pitch) - pivot * Math.sin(pitch) + Math.sin(Math.PI * swing) * gait.clearance,
    pitch,
  };
}

/** The distance in m from the person forward to the center of the boot at the moment of a contact. */
export function contactForward(motion: Stride, dims: Dims, speed: number): number {
  const { cycle, stance, strike } = gaitOf(motion, dims, speed);
  return cycle * stance * strike + (toeOf(dims) - heelOf(dims)) / 2;
}

const wrap = (value: number) => ((value % 1) + 1) % 1;

/** Moves a foot up or down to the ground below it, and turns the sole along the slope. */
function onFloor(dims: Dims, foot: FootTarget, right: number, floor: PoseInput['floor']): FootTarget {
  if (!floor) return foot;
  const toe = floor(foot.forward + toeOf(dims), right);
  const heel = floor(foot.forward - heelOf(dims), right);
  const slope = Math.atan2(toe - heel, toeOf(dims) + heelOf(dims));
  const middle = heel + ((toe - heel) * heelOf(dims)) / (toeOf(dims) + heelOf(dims));
  return { forward: foot.forward - dims.ankle * Math.sin(slope), height: foot.height + middle, pitch: foot.pitch + slope };
}

/** Bends one leg so that its ankle is at `foot`. */
function bendLeg(dims: Dims, out: Pose, side: 'L' | 'R', foot: FootTarget, hipHeight: number) {
  const { thigh, shin } = dims;
  const down = hipHeight - foot.height;
  const reach = Math.min(thigh + shin, Math.max(Math.abs(thigh - shin) + 0.05, Math.hypot(foot.forward, down)));
  const lead = Math.acos(Math.min(1, (thigh ** 2 + reach ** 2 - shin ** 2) / (2 * thigh * reach)));
  const knee = Math.acos(Math.min(1, Math.max(-1, (reach ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin))));
  const hip = Math.atan2(foot.forward, down) + lead;
  out.angles[`hip${side}`][0] = hip;
  out.angles[`knee${side}`][0] = -knee;
  out.angles[`ankle${side}`][0] = foot.pitch - hip + knee;
}

/** Places both feet. A foot with `carries` is on the ground, and the hips stay in its reach. */
function placeFeet(dims: Dims, out: Pose, feet: { foot: FootTarget; carries: boolean }[], wanted: number) {
  const leg = (dims.thigh + dims.shin) * 0.995;
  let hipHeight = wanted;
  for (const { foot, carries } of feet) {
    if (carries) hipHeight = Math.min(hipHeight, foot.height + Math.sqrt(Math.max(0, leg * leg - foot.forward ** 2)));
  }
  out.lift = hipHeight - dims.hipY;
  bendLeg(dims, out, 'L', feet[0]!.foot, hipHeight);
  bendLeg(dims, out, 'R', feet[1]!.foot, hipHeight);
}

function stride(dims: Dims, out: Pose, motion: Stride, phase: number, speed: number, crouch: number, floor: PoseInput['floor']) {
  const gait = gaitOf(motion, dims, speed);
  const leg = (dims.thigh + dims.shin) * 0.995;
  const step = wrap((phase - 0.25) * 2);
  const contact = gait.stance * 2;
  let wanted = dims.hipY;
  let rise = 0;
  if (motion !== 'walk') {
    const ends = [footPath(dims, gait, 0), footPath(dims, gait, gait.stance)].map((foot) => foot.height + Math.sqrt(Math.max(0, leg * leg - foot.forward ** 2)));
    const flight = Math.max(0, (step - contact) / (1 - contact));
    rise = 4 * flight * (1 - flight) * gait.bounce;
    wanted = Math.min(...ends) + rise - (step < contact ? Math.sin((Math.PI * step) / contact) * dims.hipY * 0.04 : 0);
  }
  const feet = [0.25, 0.75].map((start, i) => {
    const u = wrap(phase - start);
    const foot = onFloor(dims, footPath(dims, gait, u), (i ? 1 : -1) * dims.hip, floor);
    const carries = motion === 'walk' || u < gait.stance;
    if (!carries) foot.height += rise * 0.8;
    return { foot, carries };
  });
  placeFeet(dims, out, feet, wanted - crouch * dims.hipY * 0.2);
}

/**
 * The angles of a limb with two parts that ends at `target`, relative to its first joint.
 * `bend` is -1 for a knee and 1 for an elbow. A target out of reach gives the nearest possible limb.
 */
function solveLimb(target: Vector3, upper: number, lower: number, bend: -1 | 1): { swing: number; splay: number; joint: number } {
  const reach = Math.min((upper + lower) * 0.998, Math.max(Math.abs(upper - lower) + 0.04, target.length()));
  const point = target.clone().setLength(reach);
  const joint = Math.acos(Math.min(1, Math.max(-1, (reach ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower))));
  const along = upper + lower * Math.cos(joint);
  const splay = Math.asin(Math.min(0.97, Math.max(-0.97, point.x / along)));
  const swing = Math.atan2(-point.z, -point.y) - Math.atan2(bend * lower * Math.sin(joint), along * Math.cos(splay));
  return { swing: Math.atan2(Math.sin(swing), Math.cos(swing)), splay, joint: bend * joint };
}

/** The shoulder joint of a person whose trunk leans forward. The hips are at their rest position. */
function shoulderOf(dims: Dims, sign: -1 | 1, lean: number): Vector3 {
  const above = dims.spine * 0.7 + shoulderHeight(dims);
  return new Vector3(sign * dims.shoulder, dims.hipY + dims.spine * 0.3 + above * Math.cos(lean), -above * Math.sin(lean));
}

/** The wrist of an arm that hangs down. */
export function armRest(dims: Dims, sign: -1 | 1, lean: number): Vector3 {
  const arm = (dims.upperArm + dims.foreArm) * 0.97;
  return shoulderOf(dims, sign, lean).add(new Vector3(sign * arm * 0.14, -arm * 0.98, -arm * 0.1));
}

function ride(dims: Dims, out: Pose, { hands, feet, lean }: Reach, turn: number) {
  const a = out.angles;
  a.spine[0] = -lean;
  a.head[0] = lean * 0.8;
  a.head[1] = turn * 0.6;
  for (const [i, side, sign] of [[0, 'L', -1], [1, 'R', 1]] as const) {
    const drop = dims.limb * 0.3;
    const leg = solveLimb(feet[i].clone().sub(new Vector3(sign * dims.hip, dims.hipY - drop, 0)), dims.thigh - drop, dims.shin, -1);
    a[`hip${side}`][0] = leg.swing;
    a[`hip${side}`][2] = leg.splay;
    a[`knee${side}`][0] = leg.joint;
    a[`ankle${side}`][0] = Math.min(0.6, Math.max(-0.7, -leg.swing - leg.joint));
    const arm = solveLimb(hands[i].clone().sub(shoulderOf(dims, sign, lean)).applyAxisAngle(new Vector3(1, 0, 0), lean), dims.upperArm, dims.foreArm, 1);
    a[`shoulder${side}`][0] = arm.swing;
    a[`shoulder${side}`][2] = arm.splay;
    a[`elbow${side}`][0] = arm.joint;
  }
}

export function computePose(dims: Dims, input: PoseInput, out: Pose): Pose {
  const a = out.angles;
  for (const name of BONE_NAMES) a[name].fill(0);
  out.lift = 0;
  out.shift = 0;
  const { motion, phase, time, speed = 1.2, climb = 0, carrying = false, wave = 0, bow = 0, crouch = 0, lean = 0, floor } = input;
  const cycle = phase * Math.PI * 2;
  const breathe = Math.sin(time * 1.7);
  a.lids[0] = -blink(time) * 0.95;
  a.shoulderL[2] = -0.13;
  a.shoulderR[2] = 0.13;
  a.elbowL[0] = 0.18;
  a.elbowR[0] = 0.18;

  if (motion === 'ride') {
    if (input.reach) ride(dims, out, input.reach, input.turn ?? 0);
    return out;
  }

  if (motion === 'crawl') {
    const s = Math.sin(cycle);
    const reach = dims.thigh + dims.limb * 0.9;
    const arm = dims.upperArm + dims.foreArm * 1.05 + dims.limb * 0.7;
    const rise = Math.asin(Math.min(0.9, Math.max(0.19, (arm - reach) / (dims.spine + dims.chest))));
    const tilt = Math.PI / 2 - rise;
    out.lift = reach - dims.hipY;
    a.hips[0] = -tilt;
    a.hips[2] = s * 0.07;
    a.hips[1] = s * 0.09;
    a.spine[0] = 0.04;
    a.head[0] = tilt - 0.26 + breathe * 0.04;
    a.head[1] = Math.sin(time * 0.7) * 0.25;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const step = s * sign;
      const raise = Math.max(0, Math.cos(cycle) * sign);
      a[`hip${side}`][0] = tilt + step * 0.32 + raise * 0.08;
      a[`knee${side}`][0] = -1.57 - raise * 0.25;
      a[`ankle${side}`][0] = -0.9;
      a[`shoulder${side}`][0] = tilt - 0.02 - step * 0.34 + raise * 0.18;
      a[`shoulder${side}`][2] = -sign * 0.08;
      a[`elbow${side}`][0] = 0.06 + raise * 0.5;
    }
    return out;
  }

  if (motion === 'held') {
    a.hips[0] = 0.06;
    a.head[0] = breathe * 0.05;
    a.head[1] = Math.sin(time * 0.8) * 0.45;
    for (const [side, sign] of [['L', -1], ['R', 1]] as const) {
      a[`hip${side}`][0] = 1.25 + Math.sin(time * 2.4 + sign) * 0.1;
      a[`hip${side}`][2] = sign * 0.25;
      a[`knee${side}`][0] = -0.9 + Math.sin(time * 2.4 + sign * 2) * 0.15;
      a[`shoulder${side}`][0] = 0.5 + Math.sin(time * 1.9 + sign * 2) * 0.18;
      a[`shoulder${side}`][2] = sign * 0.4;
      a[`elbow${side}`][0] = 0.8;
    }
    return out;
  }

  if (motion === 'idle') {
    a.chest[0] = breathe * 0.015;
    a.head[0] = breathe * 0.015;
    a.head[1] = Math.sin(time * 0.43) * Math.sin(time * 0.17) * 0.3;
    a.shoulderL[2] -= breathe * 0.015;
    a.shoulderR[2] += breathe * 0.015;
    a.hipL[2] = -0.03;
    a.hipR[2] = 0.03;
    if (floor || crouch > 0) {
      const feet = [-1, 1].map((side) => ({ foot: onFloor(dims, { forward: 0, height: dims.ankle, pitch: 0 }, side * dims.hip, floor), carries: true }));
      placeFeet(dims, out, feet, dims.hipY * (1 - 0.2 * crouch));
    }
  } else if (motion === 'fly') {
    a.head[0] = lean * 0.6;
    a.chest[0] = lean * 0.12;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const sway = Math.sin(time * 1.3 + sign) * 0.05;
      a[`hip${side}`][0] = 0.14 + sign * 0.07 - lean * 0.12 + sway;
      a[`hip${side}`][2] = -sign * 0.05;
      a[`knee${side}`][0] = -0.42 + lean * 0.2 - sway;
      a[`ankle${side}`][0] = -0.25 - lean * 0.35;
      a[`shoulder${side}`][0] = 0.06;
      a[`shoulder${side}`][2] = -sign * 0.16;
      a[`elbow${side}`][0] = 1.45;
    }
    return out;
  } else if (motion === 'air') {
    const up = Math.min(1, Math.max(-1, climb / 2.5));
    const tuck = 0.35 + Math.max(0, -up) * 0.1;
    a.spine[0] = -0.14;
    a.head[0] = 0.08;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      a[`hip${side}`][0] = sign * 0.12 + tuck * 0.3;
      a[`knee${side}`][0] = -0.2 - tuck * 0.75;
      a[`ankle${side}`][0] = -0.1;
      a[`shoulder${side}`][0] = 0.55 + up * 0.5;
      a[`shoulder${side}`][2] = -sign * 0.45;
      a[`elbow${side}`][0] = 0.55;
    }
  } else {
    stride(dims, out, motion, phase, speed, crouch, floor);
    const run = motion === 'run';
    const hop = motion === 'hop';
    a.spine[0] = run ? -0.2 : hop ? -0.14 : -0.05;
    a.chest[1] = Math.sin(cycle) * 0.08;
    a.head[0] = run ? 0.12 : hop ? 0.08 : 0.03;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const s = Math.sin(cycle) * sign;
      a[`shoulder${side}`][0] = run ? -s * 0.825 : hop ? 0.25 - s * 0.36 : -s * 0.375;
      a[`elbow${side}`][0] = run ? 1.45 : hop ? 0.55 : 0.3 + Math.max(0, -s) * 0.3;
      if (hop) a[`shoulder${side}`][2] = -sign * 0.35;
    }
  }
  a.spine[0] -= lean + crouch * 0.25;

  if (carrying) {
    a.spine[0] += 0.07;
    for (const [side, sign] of [['L', -1], ['R', 1]] as const) {
      a[`shoulder${side}`][0] = 0.3;
      a[`shoulder${side}`][2] = sign * 0.1;
      a[`shoulder${side}`][1] = sign * 0.5;
      a[`elbow${side}`][0] = 1.3;
    }
  } else if (wave > 0) {
    a.shoulderR[2] += wave * 2.35;
    a.elbowR[2] = wave * (0.55 + Math.sin(time * 9) * 0.4);
    a.elbowR[0] *= 1 - wave;
    a.head[2] = wave * -0.08;
  }
  if (bow > 0) {
    out.lift -= bow * dims.hipY * 0.3;
    a.hips[0] -= bow * 0.5;
    a.spine[0] -= bow * 0.3;
    a.chest[0] -= bow * 0.3;
    for (const side of ['L', 'R'] as const) {
      a[`hip${side}`][0] += bow * 1.35;
      a[`knee${side}`][0] -= bow * 1.6;
    }
  }
  return out;
}
