import { Bone, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { CrewMember } from '../core/types';
import { dimsOf, shoulderHeight, type Dims } from './dims';
import { PartList } from './geometry';
import { faceTraits } from './face-shape';
import { buildHead, EYE_DEPTH, EYE_HEIGHT } from './head';
import { sortForHelmet } from './helmet-fit';
import { hashString, lookOf } from './look';
import { BONE_NAMES, type BoneName } from './pose';
import { BONE_INDEX } from './palette';
import { buildSuit } from './suit';

/** Makes the bones in their rest positions. */
export function skeletonFor(d: Dims): Record<BoneName, Bone> {
  const bones = Object.fromEntries(BONE_NAMES.map((name) => [name, new Bone()])) as Record<BoneName, Bone>;
  const link = (name: BoneName, parent: BoneName, x: number, y: number, z = 0) => {
    bones[parent].add(bones[name]);
    bones[name].position.set(x, y, z);
  };
  bones.hips.position.set(0, d.hipY, 0);
  link('spine', 'hips', 0, d.spine * 0.3);
  link('chest', 'spine', 0, d.spine * 0.7);
  link('head', 'chest', 0, d.chest + d.neck);
  link('lids', 'head', 0, d.head * EYE_HEIGHT, -d.head * EYE_DEPTH);
  for (const [s, side] of [[-1, 'L'], [1, 'R']] as const) {
    link(`shoulder${side}`, 'chest', s * d.shoulder, shoulderHeight(d));
    link(`elbow${side}`, `shoulder${side}`, 0, -d.upperArm);
    link(`hip${side}`, 'hips', s * d.hip, -d.limb * 0.3);
    link(`knee${side}`, `hip${side}`, 0, -d.thigh + d.limb * 0.3);
    link(`ankle${side}`, `knee${side}`, 0, -d.shin);
  }
  return bones;
}

/** Builds the geometry of the suit and the head in the rest pose. The parts that the helmet hides are at the end. */
export function bodyGeometry(member: CrewMember): BufferGeometry {
  const d = dimsOf(member.type);
  const bones = skeletonFor(d);
  bones.hips.updateMatrixWorld(true);
  const look = lookOf(member);
  const parts = new PartList();
  const origin = (name: BoneName) => bones[name].getWorldPosition(new Vector3());
  buildSuit(parts, d, origin, look.accent, member.type.endsWith('female'));

  parts.offset(BONE_INDEX.head, origin('head'));
  parts.offset(BONE_INDEX.lids, origin('lids'));
  buildHead(parts, BONE_INDEX.head, BONE_INDEX.lids, d.head, look, { youth: member.type === 'baby' ? 1 : member.type.startsWith('kid') ? 0.8 : member.type.startsWith('teen') ? 0.4 : 0, female: member.type.endsWith('female'), traits: faceTraits(hashString(`${member.id} face`)) }, hashString(member.id));

  return sortForHelmet(parts.build(), d);
}
