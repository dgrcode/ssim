import { CatmullRomCurve3, Color, Vector3 } from 'three';
import { ring, type PartList, type Placement } from './geometry';
import type { Look } from './look';
import { HAIR } from './paint';
import { curve, gradient, lerp, loft, polar, smoothstep, strand, surfacePoint, type Sdf } from './sculpt';

const wrap = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

/** The hairline as an angle from the top of the head for each azimuth. */
const HAIRLINE: [number, number][] = [[0, 0.86], [0.5, 0.9], [0.95, 1.08], [1.25, 1.52], [1.42, 1.6], [1.66, 1.38], [2.05, 1.95], [2.6, 2.2], [Math.PI, 2.24]];
const hairline = (azimuth: number) => curve(HAIRLINE, wrap(azimuth));

/** The angle in rad from a point of the head up to the hairline. It is positive where the hair grows. */
export const hairEdge = (p: Vector3) => hairline(Math.atan2(p.x, -p.z)) - Math.acos(Math.max(-1, Math.min(1, p.y / p.length())));

export interface Lock {
  root: Vector3;
  length: number;
  /** Distance from the head surface at the middle of the lock. */
  lift: number;
  width: number;
  /** The growth direction at a point. */
  flow: (p: Vector3) => Vector3;
  /** The number of segments. */
  steps?: number;
  curl?: { radius: number; turns: number; phase: number };
}

const STEPS = 6;
/** The number of sides of a lock. */
const SIDES = 6;

function growLock(head: Sdf, lock: Lock): Vector3[] {
  const steps = lock.steps ?? (lock.curl ? STEPS * 2 : STEPS);
  const p = lock.root.clone();
  const normal = gradient(head, p, new Vector3());
  const direction = lock.flow(p).addScaledVector(normal, 0.5).normalize();
  const path = [p.clone().addScaledVector(normal, -0.02)];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    direction.lerp(lock.flow(p), 0.5).normalize();
    p.addScaledVector(direction, lock.length / steps);
    const gap = lock.lift * Math.sin(Math.PI * Math.min(0.85, 0.2 + t * 0.65)) - head(p.x, p.y, p.z);
    if (gap > 0) p.addScaledVector(gradient(head, p, normal), gap);
    else if (gap < -0.05 && p.y > -0.4 && !lock.curl) p.addScaledVector(gradient(head, p, normal), (gap + 0.05) * 0.7);
    const point = p.clone();
    if (lock.curl) {
      const a = lock.curl.phase + t * lock.curl.turns * Math.PI * 2;
      const side = new Vector3().crossVectors(direction, normal).normalize();
      point.addScaledVector(side, Math.cos(a) * lock.curl.radius).addScaledVector(normal, Math.sin(a) * lock.curl.radius);
    }
    path.push(point);
  }
  return path;
}

export type AddLock = (lock: Lock, tone?: number) => void;

/** Returns a function that adds one lock of hair to `parts`. `head` is the surface that the lock follows. */
export function lockAdder(parts: PartList, bone: number, head: Sdf, base: Color, place: Placement, random: () => number): AddLock {
  const shade = new Color();
  return (lock, tone = 1) => {
    const path = growLock(head, lock);
    const vary = tone * (0.82 + random() * 0.34);
    const geometry = strand(path, {
      width: (t) => lock.width * Math.min(1, 0.55 + t * 2) * (1 - t ** 3) ** 0.7,
      thickness: (t) => lock.width * 0.42 * Math.min(1, 0.6 + t * 2) * (1 - t ** 3),
      out: (p) => new Vector3(p.x, p.y - 0.1, p.z - 0.05).normalize(),
      soft: 0.6,
      sides: SIDES,
    });
    const streaks = Array.from({ length: SIDES }, () => 0.84 + random() * 0.32);
    const count = geometry.getAttribute('position').count;
    const sides = count / path.length;
    const along = new Float32Array(count).map((_, i) => Math.floor(i / sides) / (path.length - 1));
    let vertex = 0;
    parts.add(bone, geometry, () => {
      const i = vertex++;
      const t = along[i]!;
      return shade.copy(base).multiplyScalar(vary * streaks[i % sides]! * lerp(0.68, 1.12, smoothstep(0, 0.7, t)));
    }, place);
  };
}

/** The number of points along a large lock. */
const LENGTHS = 12;
const COOL = new Color(0x5a78b8);

/**
 * Adds the hair to `parts`: a cap that is close to the skin, and large tapered locks that lie over it like the hair of a sculpture.
 * `head` is the head surface in units of the head radius `r`. `center` is the height of its origin above the bone.
 */
export function addHair(parts: PartList, bone: number, head: Sdf, r: number, center: number, style: Look['style'], tint: number, random: () => number) {
  const origin = new Vector3();
  const jitter = (amount: number) => (random() - 0.5) * 2 * amount;
  const base = new Color(tint);
  const place = { at: [0, center, 0] as [number, number, number], scale: [r, r, r] as [number, number, number], rough: HAIR + 0.7 };

  const rows: Vector3[][] = [];
  const CAP_ROWS = 18;
  for (let i = 0; i <= CAP_ROWS; i++) {
    const row: Vector3[] = [];
    for (let j = 0; j < 56; j++) {
      const a = -Math.PI + (j / 56) * Math.PI * 2;
      const angle = Math.max(0.001, (i / CAP_ROWS) * hairline(a));
      const d = polar(a, angle);
      row.push(surfacePoint(head, origin, d, new Vector3()).addScaledVector(d, lerp(-0.012, style === 'tuft' ? 0.014 : 0.035, smoothstep(0, 0.12, hairline(a) - angle))));
    }
    rows.push(row);
  }
  const capTint = base.clone().multiplyScalar(0.7);
  parts.add(bone, loft(rows), () => capTint, place);

  const shade = new Color();
  /** Adds one large lock along a smooth line through `points`. */
  const lock = (points: Vector3[], width: number, thickness = width * 0.42) => {
    const path = new CatmullRomCurve3(points, false, 'centripetal').getPoints(LENGTHS);
    for (const p of path) {
      const inside = 0.008 - head(p.x, p.y, p.z);
      if (inside > 0) p.addScaledVector(gradient(head, p, new Vector3()), inside);
    }
    const taper = (t: number) => Math.min(1, 0.4 + t * 2.4) * (1 - t ** 2.8) ** 0.75;
    const tone = 0.86 + random() * 0.28;
    let vertex = 0;
    parts.add(bone, strand(path, {
      width: (t) => width * taper(t), thickness: (t) => thickness * taper(t), sides: SIDES, soft: 0.25,
      out: (p) => new Vector3(p.x, Math.max(p.y, -0.15), p.z).normalize(),
    }), () => {
      const t = Math.floor(vertex / SIDES) / LENGTHS;
      const ridge = vertex++ % SIDES === 0 ? 1 : 0;
      return shade.copy(base).multiplyScalar(tone * lerp(0.62, 1.12, smoothstep(0, 0.55, t)) * (ridge ? 1.3 : 0.84)).lerp(COOL, ridge * 0.05);
    }, place);
  };
  const above = (direction: Vector3, lift: number) => surfacePoint(head, origin, direction, new Vector3()).addScaledVector(direction, lift);
  const between = (from: Vector3, to: Vector3, t: number) => from.clone().lerp(to, t).normalize();
  const partSide = random() < 0.5 ? -1 : 1;

  if (style === 'short' || style === 'tuft') {
    const baby = style === 'tuft';
    const front = polar(partSide * (baby ? 0.1 : 0.55), baby ? 0.12 : 0.5);
    const back = polar(Math.PI, 0.3);
    const count = baby ? 15 : 24;
    const layers: [number, number, number][] = baby ? [[0.45, 0.95, 0.03], [0, 0.6, 0.04]] : [[0.72, 1.07, 0.04], [0.54, 0.95, 0.06], [0.36, 0.8, 0.08], [0.18, 0.62, 0.1], [0, 0.46, 0.115]];
    layers.forEach(([start, end, lift], layer) => {
      for (let i = 0; i < count; i++) {
        const a = ((i + (layer % 2) / 2) / count) * Math.PI * 2 - Math.PI + jitter(0.12);
        const forward = smoothstep(1.15, 0.4, Math.abs(a));
        const root = between(front, back, smoothstep(0, Math.PI, Math.abs(a)));
        const over = a - partSide * 0.42 * forward + jitter(0.16);
        const edge = polar(over, hairline(over) + (baby ? 0 : forward * 0.06));
        const reach = end + jitter(0.06);
        const from = Math.max(0, start + jitter(0.07));
        const at = (t: number, up: number) => above(between(root, edge, lerp(from, reach, t)), up);
        lock([at(0, 0), at(0.35, lift + forward * 0.05), at(0.7, lift + forward * 0.08), at(1, lift * 0.55 + forward * 0.07 + random() * 0.025)], (baby ? 0.085 : 0.1) * (0.75 + random() * 0.6));
      }
    });
  } else if (style === 'long') {
    const front = polar(partSide * 0.16, 0.8);
    const back = polar(Math.PI, 0.42);
    const count = 11;
    for (const [layer, start, lift, low] of [[0, 0.4, 0.05, -1.22], [0, 0.3, 0.07, -1.16], [1, 0.12, 0.09, -1.12], [2, 0, 0.125, -1.0]] as const) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < count; i++) {
          const share = (i + (layer % 2) * 0.5) / (count - 1);
          const a = side * (lerp(1.12, Math.PI + 0.08, share) + jitter(0.06) * share);
          const root = between(front, back, smoothstep(0, 0.85, share));
          const edge = polar(a, 1.42);
          const at = (t: number, up: number) => above(between(root, edge, lerp(start, 1, t)), up);
          const fall = at(1, lift + 0.05);
          const reach = low + jitter(0.15) + 0.1 * smoothstep(0.25, 0, share);
          const hang = (y: number, wide: number) => new Vector3(fall.x * wide, y, fall.z * wide + 0.03);
          lock([at(0, 0.012), at(0.35, lift), at(0.7, lift + 0.03), fall, hang(-0.3, 1.07), hang(lerp(-0.3, reach, 0.55), 1.16), hang(reach, 1.16 + jitter(0.05))], (layer === 0 ? 0.2 : 0.14) * (0.75 + random() * 0.6), 0.06);
        }
      }
    }
  } else if (style === 'ponytail') {
    const tie = polar(Math.PI, 1.12);
    const count = 34;
    for (let i = 0; i < count; i++) {
      const a = ((i + 0.5) / count) * Math.PI * 2 - Math.PI;
      const root = polar(a, hairline(a) - 0.03);
      const at = (t: number, up: number) => above(between(root, tie, t), up);
      lock([at(0, 0.004), at(0.25, 0.05), at(0.55, 0.075), at(0.85, 0.07), at(1, 0.06)], 0.115 + random() * 0.03, 0.045);
    }
    const knot = above(tie, 0.1);
    parts.add(bone, ring(0.115, 0.045), 0x2a62b8, { ...place, at: [knot.x * r, center + knot.y * r, knot.z * r], turn: [-0.35, 0, 0], rough: 0.7 });
    for (let i = 0; i < 15; i++) {
      const around = (i / 15) * Math.PI * 2;
      const [x, z] = [Math.cos(around), Math.sin(around)];
      const spread = 0.13 + random() * 0.05;
      const reach = -1.0 + jitter(0.16);
      lock([
        knot.clone().add(new Vector3(x * 0.05, z * 0.05, -0.05)),
        knot.clone().add(new Vector3(x * 0.1, 0.05 + z * 0.08, 0.15)),
        new Vector3(x * spread, 0.05, knot.z + 0.26 + z * spread),
        new Vector3(x * spread * 1.1, -0.45, knot.z + 0.18 + z * spread),
        new Vector3(x * spread * 0.5 + 0.04, reach, knot.z + 0.05 + z * 0.06),
      ], 0.125, 0.06);
    }
    for (const side of [-1, 1]) {
      const from = polar(side * 0.75, 0.93);
      lock([above(from, 0.01), above(polar(side * 0.95, 1.15), 0.06), above(polar(side * 1.08, 1.5), 0.07), above(polar(side * 1.08, 1.95), 0.05)], 0.05, 0.022);
    }
  } else {
    const total = 215;
    for (let i = 0; i < total; i++) {
      const azimuth = ((i * 2.39996) % (Math.PI * 2)) - Math.PI;
      const angle = Math.acos(1 - ((i + 0.5) / total) * 1.62);
      if (angle > hairline(azimuth) + 0.02) continue;
      const out = polar(azimuth, angle);
      const side = new Vector3().crossVectors(out, new Vector3(0.3, 1, 0.2)).normalize();
      const up = new Vector3().crossVectors(side, out);
      const [phase, size, turn] = [random() * 6.28, 0.075 + random() * 0.03, random() < 0.5 ? -1 : 1];
      const reach = 0.24 + random() * 0.12;
      const root = above(out, 0);
      lock(Array.from({ length: 8 }, (_, k) => {
        const t = k / 7;
        const angleNow = phase + turn * t * 8.2;
        const wide = size * Math.min(1, t * 3);
        return root.clone().addScaledVector(out, reach * t).addScaledVector(side, Math.cos(angleNow) * wide).addScaledVector(up, Math.sin(angleNow) * wide - t * 0.05);
      }), 0.062, 0.05);
    }
  }
}
