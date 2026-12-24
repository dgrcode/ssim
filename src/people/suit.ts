import { Color, Vector3, type BufferGeometry } from 'three';
import type { Dims } from './dims';
import { capsule, type PartList } from './geometry';
import { BONE_NAMES, type BoneName } from './pose';
import { curve, loft, smoothstep } from './sculpt';

export const SUIT = 0xe9ebee;
export const SUIT_SHADE = 0xb9bfc8;
const GLOVE = 0x43484f;
const BOOT = 0x5a6068;
const SOLE = 0x24272c;

export const BONE_INDEX = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i])) as Record<BoneName, number>;

interface Section {
  y: number;
  /** Half width and half depth. */
  rx: number;
  rz: number;
}

/** A closed tube around a vertical axis. `fold` moves the surface outward. */
function limb(x: number, z: number, sections: Section[], segments: number, fold: (y: number, angle: number) => number): BufferGeometry {
  return loft(sections.map(({ y, rx, rz }) => Array.from({ length: segments }, (_, j) => {
    const a = (j / segments) * Math.PI * 2;
    const f = fold(y, a);
    return new Vector3(x + Math.cos(a) * (rx + f), y, z + Math.sin(a) * (rz + f));
  })));
}

/** Heights from `top` to `bottom`, with a sharp edge at each value of `edges`. */
function heights(top: number, bottom: number, step: number, edges: number[]): number[] {
  const count = Math.ceil((top - bottom) / step);
  const list = Array.from({ length: count + 1 }, (_, i) => top + ((bottom - top) * i) / count);
  for (const e of edges) list.push(e + 0.0004, e - 0.0004);
  return list.sort((a, b) => b - a);
}

/** Cloth folds that go around a limb. `amount` gives their depth at a height. */
const folds = (period: number, seed: number, amount: (y: number) => number) => (y: number, a: number) => {
  const wave = Math.sin((y / period) * Math.PI * 2 + Math.sin(a + seed) * 2.6 + seed) + 0.5 * Math.sin((y / period) * 3.7 + Math.cos(a * 2 + seed * 2) * 1.5);
  return amount(y) * (Math.abs(wave) - 0.7);
};

const bump = (y: number, at: number, size: number) => Math.exp(-(((y - at) / size) ** 2));

/** Adds the cloth of the suit, the gloves, and the boots. `origin` gives the rest position of a bone. */
export function buildSuit(parts: PartList, d: Dims, origin: (name: BoneName) => Vector3, accent: number, female: boolean) {
  const r = d.limb;
  const w = d.torsoWidth;
  const white = new Color(SUIT);
  const stripe = new Color(accent);
  const shade = new Color(SUIT_SHADE);
  const depth = d.torsoDepth / w;

  const hips = origin('hips').y;
  const spine = origin('spine').y;
  const chest = origin('chest').y;
  const waist = female ? 0.78 : 0.86;
  const top = chest + d.chest;
  const profile: [number, number][] = [
    [hips - r * 1.5, 0.02], [hips - r * 0.95, 0.42], [hips - r * 0.35, 0.8], [hips + r * 0.4, female ? 1.0 : 0.95], [spine, female ? 0.95 : 0.92], [chest - d.spine * 0.1, waist],
    [chest + d.chest * 0.5, female ? 0.98 : 1.04], [chest + d.chest * 0.76, 1.04], [chest + d.chest * 0.93, 0.84], [top + d.neck * 0.3, 0.54], [top + d.neck, 0.4],
  ];
  const torsoFold = folds(r * 1.1, 1, (y) => r * 0.05 * (bump(y, chest - d.spine * 0.15, d.spine * 0.5) + 0.04));
  parts.addSkinned(limb(0, 0, heights(top + d.neck, hips - r * 1.5, r * 0.16, []).map((y) => {
    const half = curve(profile, y) * w;
    return { y, rx: half, rz: half * depth };
  }), 40, torsoFold), () => white, (p) => (p.y < chest - d.spine * 0.2
    ? [BONE_INDEX.hips, BONE_INDEX.spine, smoothstep(spine - d.spine * 0.25, spine + d.spine * 0.2, p.y)]
    : [BONE_INDEX.spine, BONE_INDEX.chest, smoothstep(chest - d.spine * 0.2, chest + d.chest * 0.3, p.y)]));

  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const shoulder = origin(`shoulder${side}`);
    const elbow = origin(`elbow${side}`);
    const wrist = elbow.y - d.foreArm * 0.82;
    const armTop = shoulder.y + r * 0.78;
    const arm: [number, number][] = [
      [wrist, 0.72], [wrist + r * 0.4, 0.8], [elbow.y - d.foreArm * 0.3, 0.98], [elbow.y, 0.94], [elbow.y + d.upperArm * 0.5, 1.03], [shoulder.y - r * 0.4, 1.08], [shoulder.y, 1.04],
    ];
    const band = [shoulder.y - d.upperArm * 0.42, shoulder.y - d.upperArm * 0.52] as const;
    const armFold = folds(r * 0.72, 2 + s, (y) => r * 0.1 * (bump(y, elbow.y, r * 1.3) + bump(y, wrist + r * 0.5, r * 0.8) * 0.7 + 0.08) * smoothstep(armTop, armTop - r, y));
    parts.addSkinned(limb(shoulder.x, shoulder.z, heights(armTop, wrist, r * 0.13, [...band]).map((y) => {
      const k = r * curve(arm, y) * Math.sqrt(Math.max(1e-4, 1 - (Math.max(0, y - shoulder.y) / (armTop - shoulder.y)) ** 2));
      return { y, rx: k, rz: k * 1.04 };
    }), 24, armFold),
      (p) => (p.y < band[0] && p.y > band[1] ? stripe : white),
      (p) => (p.y > (shoulder.y + elbow.y) / 2
        ? [BONE_INDEX.chest, BONE_INDEX[`shoulder${side}`], 1 - 0.75 * smoothstep(-0.3 * r, 1.1 * r, p.y - shoulder.y)]
        : [BONE_INDEX[`shoulder${side}`], BONE_INDEX[`elbow${side}`], smoothstep(0.6 * r, -0.6 * r, p.y - elbow.y)]));

    const hand = BONE_INDEX[`elbow${side}`];
    const g = r * 0.98;
    const palm: [number, number][] = [[-1.05, 0.02], [-0.98, 0.5], [-0.75, 0.86], [-0.3, 0.92], [0.05, 0.72], [0.3, 0.8]];
    const palmY = wrist - g * 0.35;
    parts.add(hand, limb(elbow.x, elbow.z, heights(0.3, -1.05, 0.09, []).map((y) => ({ y: palmY + y * g, rx: curve(palm, y) * g * 0.42, rz: curve(palm, y) * g * 0.72 })), 18, () => 0), GLOVE, { rough: 0.8 });
    for (let finger = 0; finger < 4; finger++) {
      const z = elbow.z + (finger - 1.5) * g * 0.35;
      const long = [0.92, 1.05, 1, 0.78][finger]!;
      const radius = g * 0.17;
      parts.add(hand, capsule(radius, g * 0.42 * long), GLOVE, { at: [elbow.x - s * g * 0.05, palmY - g * 1.12, z], turn: [0, 0, -s * 0.22], rough: 0.8 });
      parts.add(hand, capsule(radius * 0.94, g * 0.4 * long), GLOVE, { at: [elbow.x - s * g * 0.24, palmY - g * (1.2 + 0.42 * long), z], turn: [0, 0, -s * 0.62], rough: 0.8 });
    }
    parts.add(hand, capsule(g * 0.19, g * 0.4), GLOVE, { at: [elbow.x - s * g * 0.12, palmY - g * 0.45, elbow.z - g * 0.72], turn: [0.6, 0, -s * 0.15], rough: 0.8 });
    parts.add(hand, capsule(g * 0.17, g * 0.3), GLOVE, { at: [elbow.x - s * g * 0.2, palmY - g * 0.85, elbow.z - g * 0.9], turn: [0.1, 0, -s * 0.3], rough: 0.8 });

    const hip = origin(`hip${side}`);
    const knee = origin(`knee${side}`);
    const ankle = origin(`ankle${side}`);
    const cuff = ankle.y + d.shin * 0.2;
    const legTop = hip.y + r * 1.3;
    const leg: [number, number][] = [
      [cuff - r * 0.2, 0.86], [cuff + r * 0.5, 0.98], [knee.y - d.shin * 0.35, 1.13], [knee.y, 1.08], [knee.y + d.thigh * 0.45, 1.26], [hip.y - r * 0.4, 1.44], [hip.y + r * 0.6, 1.25], [legTop, 0.6],
    ];
    const seam = [cuff + r * 0.95, cuff + r * 0.6] as const;
    const legFold = folds(r * 0.8, 4 + s, (y) => r * 0.1 * (bump(y, knee.y, r * 1.5) + bump(y, cuff + r * 0.3, r) * 0.8 + bump(y, hip.y - r * 0.6, r) * 0.5 + 0.08));
    parts.addSkinned(limb(hip.x, hip.z, heights(legTop, cuff - r * 0.2, r * 0.15, [...seam]).map((y) => ({ y, rx: r * curve(leg, y), rz: r * curve(leg, y) * (1.06 + 0.16 * smoothstep(knee.y, hip.y, y)) })), 26, legFold),
      (p) => (p.y < seam[0] && p.y > seam[1] ? stripe : white),
      (p) => (p.y > (hip.y + knee.y) / 2
        ? [BONE_INDEX.hips, BONE_INDEX[`hip${side}`], 1 - smoothstep(-0.7 * r, 1.1 * r, p.y - hip.y)]
        : [BONE_INDEX[`hip${side}`], BONE_INDEX[`knee${side}`], smoothstep(0.7 * r, -0.7 * r, p.y - knee.y)]));

    const shaftTop = cuff + r * 0.1;
    const shaft = heights(shaftTop, ankle.y - d.ankle * 0.3, r * 0.2, []);
    parts.addSkinned(limb(ankle.x, ankle.z, shaft.map((y) => {
      const t = (y - shaft[shaft.length - 1]!) / (shaftTop - shaft[shaft.length - 1]!);
      const k = r * (0.92 + 0.14 * t + (t > 0.9 ? 0.05 : 0));
      return { y, rx: k, rz: k * 1.08 };
    }), 24, () => 0), () => shade, (p) => [BONE_INDEX[`knee${side}`], BONE_INDEX[`ankle${side}`], smoothstep(0.5 * r, -0.1 * r, p.y - ankle.y)], 0.7);

    const floor = ankle.y - d.ankle;
    const heel = r * 1.05;
    const toe = -r * 2.35;
    const foot = (grow: number, bottom: number, height: (t: number) => number) => loft(Array.from({ length: 23 }, (_, i) => {
      const t = 0.5 - 0.5 * Math.cos((i / 22) * Math.PI);
      const end = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.42;
      const half = Math.max(0.0005, r * curve([[0, 0.78], [0.3, 0.76], [0.68, 0.98], [1, 0.86]], t) * end * grow);
      return Array.from({ length: 24 }, (_, j) => {
        const a = (-j / 24) * Math.PI * 2;
        const square = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;
        const up = Math.max(0, square(Math.sin(a), 0.7));
        return new Vector3(ankle.x + s * r * 0.12 * t + half * square(Math.cos(a), 0.6), bottom + up * height(t) * (0.25 + 0.75 * end), ankle.z + (heel + (toe - heel) * t) * (grow > 1 ? 1.03 : 1));
      });
    }));
    const rise = d.ankle;
    parts.add(BONE_INDEX[`ankle${side}`], foot(1, floor + rise * 0.2, (t) => curve([[0, rise * 0.95], [0.4, rise * 1.05], [0.75, rise * 0.62], [1, rise * 0.48]], t)), BOOT, { rough: 0.75 });
    parts.add(BONE_INDEX[`ankle${side}`], foot(1.1, floor, () => rise * 0.26), SOLE, { rough: 0.95 });
  }
}
