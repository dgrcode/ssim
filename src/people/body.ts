import { Bone, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { CrewMember } from '../core/types';
import { dimsOf, type Dims } from './dims';
import { ball, box, capsule, PartList, ring, tube } from './geometry';
import { buildHead, EYE_DEPTH, EYE_HEIGHT } from './head';
import { hashString, lookOf } from './look';
import { BONE_NAMES, type BoneName } from './pose';
import { BONE_INDEX, buildSuit, SUIT, SUIT_SHADE } from './suit';

const METAL = 0x9aa3ad;
const DARK = 0x3b414b;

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
    link(`shoulder${side}`, 'chest', s * d.shoulder, d.chest - d.limb * 0.9);
    link(`elbow${side}`, `shoulder${side}`, 0, -d.upperArm);
    link(`hip${side}`, 'hips', s * d.hip, -d.limb * 0.3);
    link(`knee${side}`, `hip${side}`, 0, -d.thigh + d.limb * 0.3);
    link(`ankle${side}`, `knee${side}`, 0, -d.shin);
  }
  return bones;
}

/** Builds the geometry of the suit and the head in the rest pose. */
export function bodyGeometry(member: CrewMember): BufferGeometry {
  const d = dimsOf(member.type);
  const bones = skeletonFor(d);
  bones.hips.updateMatrixWorld(true);
  const look = lookOf(member);
  const parts = new PartList();
  const origin = (name: BoneName) => bones[name].getWorldPosition(new Vector3());
  const on = (name: BoneName) => {
    const o = origin(name);
    return {
      add(geometry: BufferGeometry, tint: number, placement: Parameters<PartList['add']>[3] = {}) {
        const at = placement.at ?? [0, 0, 0];
        parts.add(BONE_INDEX[name], geometry, tint, { ...placement, at: [at[0] + o.x, at[1] + o.y, at[2] + o.z] });
      },
    };
  };
  const w = d.torsoWidth;
  const depth = d.torsoDepth / w;
  const r = d.limb;
  const hips = on('hips');
  hips.add(ring(w * 0.95, r * 0.2), METAL, { at: [0, d.spine * 0.22, 0], turn: [Math.PI / 2, 0, 0], scale: [1, depth, 1], rough: 0.35 });
  hips.add(box(w * 0.3, r * 0.6, r * 0.3, r * 0.1), look.accent, { at: [0, d.spine * 0.22, -d.torsoDepth * 0.98] });

  buildSuit(parts, d, origin, look.accent, member.type.endsWith('female'));

  const chest = on('chest');
  const c = d.chest;
  chest.add(ring(d.head * 0.82, r * 0.26), METAL, { at: [0, c + d.neck * 0.7, 0], turn: [Math.PI / 2, 0, 0], rough: 0.3 });
  chest.add(ring(d.head * 0.98, r * 0.14), look.accent, { at: [0, c + d.neck * 0.3, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 0.85, 1] });
  chest.add(box(w * 0.85, c * 0.3, r * 0.55, r * 0.2), SUIT_SHADE, { at: [0, c * 0.2, -d.torsoDepth * 0.93] });
  for (const [x, tint] of [[-0.24, 0x2fbf71], [0, 0xf2b33d], [0.24, 0x2f7de1]] as const) {
    chest.add(ball(r * 0.13, 10), tint, { at: [x * w, c * 0.22, -d.torsoDepth * 0.93 - r * 0.28], scale: [1, 1, 0.5], rough: 0.2 });
  }
  for (const s of [-1, 1]) {
    chest.add(tube(r * 0.1, r * 0.1, c * 0.5), DARK, { at: [s * w * 0.55, c * 0.38, -d.torsoDepth * 0.82], turn: [0.1, 0, s * 0.35] });
    chest.add(box(w * 0.18, c * 0.8, r * 0.3, r * 0.1), SUIT_SHADE, { at: [s * w * 0.6, c * 0.55, d.torsoDepth * 0.9] });
  }
  const packZ = d.torsoDepth + w * 0.26;
  chest.add(box(w * 1.6, c * 1.12, w * 0.68, w * 0.2), SUIT, { at: [0, c * 0.46, packZ] });
  chest.add(box(w * 1.63, c * 0.14, w * 0.71, c * 0.05), look.accent, { at: [0, c * 0.14, packZ] });
  for (const s of [-1, 1]) {
    chest.add(capsule(w * 0.15, c * 0.62), METAL, { at: [s * w * 0.45, c * 0.4, packZ + w * 0.32], rough: 0.3 });
    chest.add(tube(w * 0.07, w * 0.09, r * 0.5), DARK, { at: [s * w * 0.45, c * 1.04, packZ] });
  }

  parts.offset(BONE_INDEX.head, origin('head'));
  parts.offset(BONE_INDEX.lids, origin('lids'));
  buildHead(parts, BONE_INDEX.head, BONE_INDEX.lids, d.head, look, { youth: member.type === 'baby' ? 1 : member.type.startsWith('kid') ? 0.8 : member.type.startsWith('teen') ? 0.4 : 0, female: member.type.endsWith('female') }, hashString(member.id));

  return parts.build();
}
