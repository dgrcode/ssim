import type { Dims } from './dims';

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
 */
export type Motion = 'idle' | 'walk' | 'run' | 'hop' | 'air' | 'crawl' | 'held';

export interface PoseInput {
  motion: Motion;
  /** Gait phase in cycles. One cycle is two steps. */
  phase: number;
  /** Real seconds, for breathing and blinking. */
  time: number;
  /** Vertical speed in m/s, for `air`. */
  climb?: number;
  /** True when the arms hold a baby. */
  carrying?: boolean;
  /** From 0 to 1: the weight of a greeting wave. */
  wave?: number;
  /** From 0 to 1: a bow to the ground with bent knees. */
  bow?: number;
}

export function createPose(): Pose {
  const angles = Object.fromEntries(BONE_NAMES.map((n) => [n, [0, 0, 0]])) as Pose['angles'];
  return { angles, lift: 0, shift: 0 };
}

/** The distance in m that one gait cycle covers. */
export function cycleLength(motion: Motion, dims: Dims, speed: number): number {
  const leg = dims.hipY;
  if (motion === 'crawl') return leg * 1.1;
  if (motion === 'hop') return leg * (2.2 + Math.min(speed, 4) * 0.5);
  if (motion === 'run') return leg * (2.4 + Math.min(speed, 5) * 0.2);
  return leg * (1.3 + Math.min(speed, 2) * 0.35);
}

/** Returns the eyelid closure from 0 to 1. */
export function blink(time: number): number {
  const t = (time % 3.7) / 0.16;
  return t < 1 ? Math.sin(t * Math.PI) : 0;
}

/** The lift of the hips that keeps the lower foot on the ground. */
function footDrop(dims: Dims, hip: number, knee: number): number {
  return dims.thigh * (1 - Math.cos(hip)) + dims.shin * (1 - Math.cos(hip + knee));
}

export function computePose(dims: Dims, input: PoseInput, out: Pose): Pose {
  const a = out.angles;
  for (const name of BONE_NAMES) a[name].fill(0);
  out.lift = 0;
  out.shift = 0;
  const { motion, phase, time, climb = 0, carrying = false, wave = 0, bow = 0 } = input;
  const cycle = phase * Math.PI * 2;
  const breathe = Math.sin(time * 1.7);
  a.lids[0] = -blink(time) * 1.5;
  a.shoulderL[2] = -0.13;
  a.shoulderR[2] = 0.13;
  a.elbowL[0] = 0.18;
  a.elbowR[0] = 0.18;

  if (motion === 'crawl') {
    const s = Math.sin(cycle);
    const reach = dims.thigh + dims.limb * 0.9;
    out.lift = reach - dims.hipY;
    a.hips[0] = -1.38;
    a.hips[2] = s * 0.07;
    a.hips[1] = s * 0.09;
    a.spine[0] = 0.04;
    a.head[0] = 1.12 + breathe * 0.04;
    a.head[1] = Math.sin(time * 0.7) * 0.25;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const step = s * sign;
      const raise = Math.max(0, Math.cos(cycle) * sign);
      a[`hip${side}`][0] = 1.38 + step * 0.32 + raise * 0.08;
      a[`knee${side}`][0] = -1.57 - raise * 0.25;
      a[`ankle${side}`][0] = -0.9;
      a[`shoulder${side}`][0] = 1.36 - step * 0.34 + raise * 0.18;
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
  } else if (motion === 'walk' || motion === 'run') {
    const run = motion === 'run';
    const stride = run ? 0.75 : 0.5;
    a.spine[0] = run ? -0.2 : -0.05;
    a.chest[1] = Math.sin(cycle) * 0.08;
    a.head[0] = run ? 0.12 : 0.03;
    let drop = 1e9;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const s = Math.sin(cycle) * sign;
      const forward = Math.max(0, Math.cos(cycle) * sign);
      const hip = s * stride + (run ? 0.15 : 0);
      const knee = -(forward * (run ? 1.6 : 1.0) + (run ? 0.35 : 0.08));
      a[`hip${side}`][0] = hip;
      a[`knee${side}`][0] = knee;
      a[`ankle${side}`][0] = -(hip + knee) * 0.7;
      a[`shoulder${side}`][0] = -s * stride * (run ? 1.1 : 0.75);
      a[`elbow${side}`][0] = run ? 1.45 : 0.3 + Math.max(0, -s) * 0.3;
      drop = Math.min(drop, footDrop(dims, hip, knee));
    }
    out.lift = -drop + (run ? Math.abs(Math.cos(cycle)) * dims.hipY * 0.07 : 0);
  } else {
    const hop = motion === 'hop';
    const s = Math.sin(cycle);
    const up = hop ? Math.abs(Math.sin(cycle)) : Math.min(1, Math.max(-1, climb / 2.5));
    const tuck = hop ? 1 - up : 0.35 + Math.max(0, -up) * 0.1;
    a.spine[0] = -0.14;
    a.head[0] = 0.08;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const split = hop ? s * sign * 0.45 : sign * 0.12;
      a[`hip${side}`][0] = split + tuck * 0.3;
      a[`knee${side}`][0] = -0.2 - tuck * 0.75;
      a[`ankle${side}`][0] = -0.1;
      a[`shoulder${side}`][0] = hop ? -split * 0.8 + 0.25 : 0.55 + up * 0.5;
      a[`shoulder${side}`][2] = -sign * 0.45;
      a[`elbow${side}`][0] = 0.55;
    }
    if (hop) out.lift = up * dims.hipY * 0.12 - footDrop(dims, 0.3 * tuck, -0.2 - tuck * 0.75);
  }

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
