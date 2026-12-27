import { Color, Vector3, type BufferGeometry } from 'three';
import type { Dims } from './dims';
import { capsule, ring, type PartList } from './geometry';
import { buildHarness } from './harness';
import { BONE_INDEX, SUIT, SUIT_SHADE, UNDER, UNDER_DARK } from './palette';
import type { BoneName } from './pose';
import { clip, curve, loft, smoothstep } from './sculpt';
import { sleeveTop } from './shoulder';
import { torsoOf } from './torso';

interface Section {
  y: number;
  /** Half width and half depth. */
  rx: number;
  rz: number;
}

/** A closed tube around a vertical axis. `lift` moves the surface outward. */
function limb(x: number, z: number, sections: Section[], segments: number, lift: (y: number, angle: number) => number): BufferGeometry {
  return loft(sections.map(({ y, rx, rz }) => Array.from({ length: segments }, (_, j) => {
    const a = (j / segments) * Math.PI * 2;
    const f = lift(y, a);
    return new Vector3(x + Math.cos(a) * (rx + f), y, z + Math.sin(a) * (rz + f));
  })));
}

/** A part of a limb with ribs. */
interface Ribs {
  middle: number;
  /** Half of the length. */
  reach: number;
  period: number;
}

const ribLift = ({ middle, reach, period }: Ribs, y: number) =>
  Math.abs(Math.sin(((y - middle) / period) * Math.PI)) ** 0.7 * smoothstep(reach, reach - period, Math.abs(y - middle));

/** Heights from `top` to `bottom`, with more rows on the ribs and a sharp edge at each value of `edges`. */
function heights(top: number, bottom: number, step: number, ribs: Ribs | null = null, edges: number[] = []): number[] {
  const count = Math.ceil((top - bottom) / step);
  const list = Array.from({ length: count + 1 }, (_, i) => top + ((bottom - top) * i) / count).filter((y) => !ribs || Math.abs(y - ribs.middle) > ribs.reach);
  if (ribs) {
    const rows = Math.round((ribs.reach * 2) / (ribs.period / 5));
    for (let i = 0; i <= rows; i++) list.push(ribs.middle + ribs.reach * (1 - (2 * i) / rows));
  }
  for (const e of edges) list.push(e + 0.0004, e - 0.0004);
  return list.sort((a, b) => b - a);
}

/** Soft cloth folds that go around a limb. `amount` gives their depth at a height. */
const folds = (period: number, seed: number, amount: (y: number) => number) => (y: number, a: number) => {
  const wave = Math.sin((y / period) * Math.PI * 2 + Math.sin(a + seed) * 2.6 + seed) + 0.5 * Math.sin((y / period) * 3.7 + Math.cos(a * 2 + seed * 2) * 1.5);
  return amount(y) * (Math.abs(wave) - 0.7);
};

const bump = (y: number, at: number, size: number) => Math.exp(-(((y - at) / size) ** 2));

/** Gives the first and the last loop of a shoe normals along its length. Each of these loops is almost one point. */
function pointed(shoe: BufferGeometry, segments: number): BufferGeometry {
  const normal = shoe.getAttribute('normal');
  for (let i = 0; i < segments; i++) {
    normal.setXYZ(i, 0, 0, 1);
    normal.setXYZ(normal.count - 1 - i, 0, 0, -1);
  }
  return shoe;
}

/** Adds the suit with the yoke, the gloves, and the shoes. The sleeves start at `sleeveTop`, and `ShoulderCloth` fills the space to the trunk. `origin` gives the rest position of a bone. */
export function buildSuit(parts: PartList, d: Dims, origin: (name: BoneName) => Vector3, accent: number, female: boolean) {
  const r = d.limb;
  const white = new Color(SUIT);
  const blue = new Color(UNDER);
  const stripe = new Color(accent);

  const spine = origin('spine').y;
  const chestAt = origin('chest');
  const chest = chestAt.y;
  const torso = torsoOf(d, female);
  const torsoWeights = (p: Vector3): [number, number, number] => (p.y < chest - d.spine * 0.2
    ? [BONE_INDEX.hips, BONE_INDEX.spine, smoothstep(spine - d.spine * 0.25, spine + d.spine * 0.2, p.y)]
    : [BONE_INDEX.spine, BONE_INDEX.chest, smoothstep(chest - d.spine * 0.2, chest + d.chest * 0.3, p.y)]);
  const torsoFold = folds(r * 1.5, 1, (y) => r * 0.035 * bump(y, -d.spine * 0.25, d.spine * 0.5));
  parts.addSkinned(loft(heights(torso.top, torso.bottom, r * 0.16).map((y) => Array.from({ length: 48 }, (_, j) => {
    const a = (j / 48) * Math.PI * 2;
    return torso.point(a, y, torsoFold(y, a)).add(chestAt);
  }))), (p) => (p.y > chest + d.chest * 0.12 && (p.y > chest + d.chest * 0.36 || Math.abs(p.x) > d.torsoWidth * 0.5) ? blue : white), torsoWeights);
  buildHarness(parts, d, torso, chestAt, accent, torsoWeights);

  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const shoulder = origin(`shoulder${side}`);
    const elbow = origin(`elbow${side}`);
    const wrist = elbow.y - d.foreArm * 0.82;
    const cuff = elbow.y - d.foreArm * 0.7;
    const { drop, rx: topWidth, rz: topDepth } = sleeveTop(d);
    const top = shoulder.y - drop;
    const arm: [number, number][] = [
      [cuff, 0.75], [elbow.y - d.foreArm * 0.32, 0.91], [elbow.y, 0.87], [elbow.y + d.upperArm * 0.35, 0.96], [top, topWidth / r],
    ];
    const armRibs: Ribs = { middle: elbow.y, reach: Math.min(r * 1.2, d.upperArm * 0.28), period: r * 0.24 };
    const bandTop = elbow.y + armRibs.reach + r * 0.22;
    const band = [bandTop, bandTop - r * 0.14] as const;
    const armFold = folds(r * 0.9, 2 + s, (y) => r * 0.018 * smoothstep(top, top - r * 0.6, y));
    parts.addSkinned(limb(shoulder.x, shoulder.z, heights(top, cuff, r * 0.1, armRibs, [...band]).map((y) => {
      const k = r * curve(arm, y);
      return { y, rx: k, rz: k * (topDepth / topWidth) };
    }), 36, (y, a) => armFold(y, a) + ribLift(armRibs, y) * r * 0.055),
      (p) => (p.y < band[0] && p.y > band[1] ? stripe : white),
      (p) => [BONE_INDEX[`shoulder${side}`], BONE_INDEX[`elbow${side}`], smoothstep(0.6 * r, -0.6 * r, p.y - elbow.y)]);

    const hand = BONE_INDEX[`elbow${side}`];
    const g = r * 0.98;
    parts.add(hand, ring(r * 0.74, r * 0.12, Math.PI * 2, 40), SUIT_SHADE, { at: [elbow.x, cuff, elbow.z], turn: [Math.PI / 2, 0, 0], rough: 0.45 });
    const wristRibs: Ribs = { middle: (cuff + wrist) / 2 - r * 0.15, reach: (cuff - wrist) / 2 + r * 0.15, period: r * 0.17 };
    parts.add(hand, limb(elbow.x, elbow.z, heights(cuff, wrist - r * 0.3, r * 0.1, wristRibs).map((y) => {
      const k = r * curve([[wrist - r * 0.3, 0.54], [wrist, 0.56], [cuff, 0.7]], y);
      return { y, rx: k * 0.92, rz: k * 1.08 };
    }), 24, (y) => ribLift(wristRibs, y) * r * 0.05), UNDER, { rough: 0.8 });
    const palm: [number, number][] = [[-1.05, 0.02], [-0.98, 0.5], [-0.75, 0.86], [-0.3, 0.92], [0.05, 0.74], [0.4, 0.7]];
    const palmY = wrist - g * 0.35;
    parts.add(hand, limb(elbow.x, elbow.z, heights(0.4, -1.05, 0.09).map((y) => ({ y: palmY + y * g, rx: curve(palm, y) * g * 0.42, rz: curve(palm, y) * g * 0.72 })), 18, () => 0), UNDER, { rough: 0.8 });
    for (let finger = 0; finger < 4; finger++) {
      const z = elbow.z + (finger - 1.5) * g * 0.35;
      const long = [0.92, 1.05, 1, 0.78][finger]!;
      const radius = g * 0.17;
      parts.add(hand, capsule(radius, g * 0.42 * long), UNDER, { at: [elbow.x - s * g * 0.05, palmY - g * 1.12, z], turn: [0, 0, -s * 0.22], rough: 0.8 });
      parts.add(hand, capsule(radius * 0.94, g * 0.4 * long), UNDER, { at: [elbow.x - s * g * 0.24, palmY - g * (1.2 + 0.42 * long), z], turn: [0, 0, -s * 0.62], rough: 0.8 });
    }
    parts.add(hand, capsule(g * 0.19, g * 0.4), UNDER, { at: [elbow.x - s * g * 0.12, palmY - g * 0.45, elbow.z - g * 0.72], turn: [0.6, 0, -s * 0.15], rough: 0.8 });
    parts.add(hand, capsule(g * 0.17, g * 0.3), UNDER, { at: [elbow.x - s * g * 0.2, palmY - g * 0.85, elbow.z - g * 0.9], turn: [0.1, 0, -s * 0.3], rough: 0.8 });

    const hip = origin(`hip${side}`);
    const knee = origin(`knee${side}`);
    const ankle = origin(`ankle${side}`);
    const hem = ankle.y + d.shin * 0.2;
    const legTop = hip.y + r * 1.3;
    const leg: [number, number][] = [
      [hem, 0.72], [knee.y - d.shin * 0.62, 0.82], [knee.y - d.shin * 0.3, 0.98], [knee.y, 0.92], [knee.y + d.thigh * 0.3, 1.06], [hip.y - r * 0.9, 1.29], [hip.y + r * 0.5, 1.23], [legTop, 0.7],
    ];
    const legRibs: Ribs = { middle: knee.y - r * 0.15, reach: r * 1.6, period: r * 0.27 };
    const legFold = folds(r * 1.1, 4 + s, (y) => r * 0.05 * (bump(y, hip.y - r * 0.8, r) + bump(y, hem + r * 0.4, r * 0.7) + 0.3));
    parts.addSkinned(limb(hip.x, hip.z, heights(legTop, hem, r * 0.15, legRibs).map((y) => ({ y, rx: r * curve(leg, y), rz: r * curve(leg, y) * (1.06 + 0.16 * smoothstep(knee.y, hip.y, y)) })), 32, (y, a) => {
      const front = Math.max(0, -Math.sin(a));
      const calf = Math.max(0, Math.sin(a)) * bump(y, knee.y - d.shin * 0.32, d.shin * 0.2) * 0.14;
      return legFold(y, a) + ribLift(legRibs, y) * r * 0.06 + r * (calf + front * front * bump(y, knee.y, r * 0.9) * 0.14);
    }), () => white, (p) => (p.y > (hip.y + knee.y) / 2
      ? [BONE_INDEX.hips, BONE_INDEX[`hip${side}`], 1 - smoothstep(-0.7 * r, 1.1 * r, p.y - hip.y)]
      : [BONE_INDEX[`hip${side}`], BONE_INDEX[`knee${side}`], smoothstep(0.7 * r, -0.7 * r, p.y - knee.y)]));
    parts.add(BONE_INDEX[`knee${side}`], ring(r * 0.78, r * 0.12, Math.PI * 2, 40), SUIT_SHADE, { at: [ankle.x, hem, ankle.z], turn: [Math.PI / 2, 0, 0], scale: [1, 1.06, 1], rough: 0.45 });

    const sockFold = folds(r * 0.5, 6 + s, (y) => r * 0.03 * smoothstep(ankle.y + d.ankle * 0.25, ankle.y + d.ankle * 0.5, y));
    parts.addSkinned(limb(ankle.x, ankle.z, heights(hem + r * 0.05, ankle.y - d.ankle * 0.35, r * 0.12).map((y) => {
      const k = r * curve([[ankle.y - d.ankle * 0.35, 0.3], [ankle.y + d.ankle * 0.12, 0.6], [ankle.y + d.ankle * 0.5, 0.68], [hem, 0.68]], y);
      return { y, rx: k, rz: k * 1.12 };
    }), 24, sockFold), () => blue, (p) => [BONE_INDEX[`knee${side}`], BONE_INDEX[`ankle${side}`], smoothstep(0.5 * r, -0.1 * r, p.y - ankle.y)], 0.8);

    const floor = ankle.y - d.ankle;
    const heel = r * 1.05;
    const toe = -r * 2.35;
    const rise = d.ankle;
    const along = (i: number, steps: number) => 0.5 - 0.5 * Math.cos((i / steps) * Math.PI);
    const square = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;
    const upAt = (j: number) => Math.max(0, square(Math.sin((-j / 28) * Math.PI * 2), 0.7));
    const foot = (bottom: number, height: (t: number) => number, k: number, steps: number) => pointed(loft(Array.from({ length: steps + 1 }, (_, i) => {
      const t = along(i, steps);
      const end = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.42;
      const half = Math.max(1e-6, r * curve([[0, 0.76], [0.3, 0.72], [0.68, 0.94], [1, 0.8]], t) * end);
      return Array.from({ length: 28 }, (_, j) => {
        const a = (-j / 28) * Math.PI * 2;
        const up = upAt(j);
        const middle = (heel + toe) / 2;
        return new Vector3(ankle.x + s * r * 0.12 * t + half * k * square(Math.cos(a), 0.6), bottom + up * height(t) * (0.25 + 0.75 * end) * k, ankle.z + middle + (heel + (toe - heel) * t - middle) * (1 + (k - 1) * 0.4));
      });
    })), 28);
    const shape = (t: number) => curve([[0, rise * 0.95], [0.38, rise * 1.08], [0.72, rise * 0.66], [1, rise * 0.48]], t);
    const bone = BONE_INDEX[`ankle${side}`];
    parts.add(bone, foot(floor + rise * 0.18, shape, 1, 22), UNDER, { rough: 0.75 });
    const upper = Array.from({ length: 45 }, (_, i) => along(i, 44)).flatMap((t) => Array.from({ length: 28 }, (_, j) => Math.min(t - 0.24 - 0.08 * upAt(j), 0.87 - 0.04 * upAt(j) - t)));
    parts.add(bone, clip(foot(floor + rise * 0.18, shape, 1.05, 44), upper), SUIT, { rough: 0.6 });
    parts.add(bone, foot(floor, () => rise * 0.27, 1.11, 22), UNDER_DARK, { rough: 0.95 });
  }
}
