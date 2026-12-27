import type { PersonType } from '../core/types';

/** The body proportions of one person type, in m. */
export interface Dims {
  height: number;
  /** Radius of the head. */
  head: number;
  hipY: number;
  /** Half of the distance between the shoulder joints. */
  shoulder: number;
  /** Half of the distance between the hip joints. */
  hip: number;
  spine: number;
  chest: number;
  neck: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  ankle: number;
  /** Radius of the limbs with the suit. */
  limb: number;
  /** Half width and half depth of the torso. */
  torsoWidth: number;
  torsoDepth: number;
}

interface Proportion {
  height: number;
  head: number;
  leg: number;
  shoulder: number;
  hip: number;
  limb: number;
  width: number;
}

const PROPORTIONS: Record<PersonType, Proportion> = {
  'adult-male': { height: 1.78, head: 0.121, leg: 0.5, shoulder: 0.235, hip: 0.1, limb: 0.072, width: 0.19 },
  'adult-female': { height: 1.66, head: 0.117, leg: 0.5, shoulder: 0.2, hip: 0.105, limb: 0.064, width: 0.163 },
  'teen-male': { height: 1.62, head: 0.117, leg: 0.5, shoulder: 0.2, hip: 0.092, limb: 0.062, width: 0.163 },
  'teen-female': { height: 1.55, head: 0.114, leg: 0.5, shoulder: 0.18, hip: 0.095, limb: 0.058, width: 0.148 },
  'kid-male': { height: 1.2, head: 0.11, leg: 0.46, shoulder: 0.155, hip: 0.08, limb: 0.052, width: 0.132 },
  'kid-female': { height: 1.18, head: 0.109, leg: 0.46, shoulder: 0.15, hip: 0.08, limb: 0.051, width: 0.128 },
  baby: { height: 0.74, head: 0.094, leg: 0.34, shoulder: 0.11, hip: 0.065, limb: 0.046, width: 0.105 },
};

export function dimsOf(type: PersonType): Dims {
  const p = PROPORTIONS[type];
  const hipY = p.height * p.leg;
  const neck = 0.035 * (p.height / 1.7);
  const trunk = p.height - hipY - neck - p.head * 2.05;
  const ankle = hipY * 0.11;
  const leg = hipY - ankle;
  const arm = p.height * 0.33;
  return {
    height: p.height,
    head: p.head,
    hipY,
    shoulder: p.shoulder,
    hip: p.hip,
    spine: trunk * 0.35,
    chest: trunk * 0.65,
    neck,
    upperArm: arm * 0.52,
    foreArm: arm * 0.48,
    thigh: leg * 0.5,
    shin: leg * 0.5,
    ankle,
    limb: p.limb,
    torsoWidth: p.width,
    torsoDepth: p.width * 0.72,
  };
}

/** The height of the shoulder joint above the chest bone. */
export const shoulderHeight = (d: Dims) => d.chest - d.limb * 1.35;
