import { Color, Vector3 } from 'three';
import type { PartList } from './geometry';
import { seeded, type HairStyle } from './look';
import { curve, gradient, lerp, loft, polar, smoothstep, strand, surfacePoint, type Sdf } from './sculpt';

const wrap = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

/** The hairline as an angle from the top of the head for each azimuth. */
const HAIRLINE: [number, number][] = [[0, 0.86], [0.5, 0.9], [0.95, 1.08], [1.25, 1.52], [1.42, 1.6], [1.66, 1.38], [2.05, 1.95], [2.6, 2.2], [Math.PI, 2.24]];
const hairline = (azimuth: number) => curve(HAIRLINE, wrap(azimuth));

interface Lock {
  root: Vector3;
  length: number;
  /** Distance from the head surface at the middle of the lock. */
  lift: number;
  width: number;
  /** The growth direction at a point. */
  flow: (p: Vector3) => Vector3;
  curl?: { radius: number; turns: number; phase: number };
}

const STEPS = 7;

function growLock(head: Sdf, lock: Lock): Vector3[] {
  const steps = lock.curl ? STEPS * 2 : STEPS;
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

/**
 * Adds the hair to `parts`: a cap that is close to the skin, and locks that grow from it.
 * `head` is the head surface in units of the head radius `r`. `center` is the height of its origin above the bone.
 */
export function addHair(parts: PartList, bone: number, head: Sdf, r: number, center: number, style: HairStyle, tint: number, seed: number) {
  const random = seeded(seed);
  const origin = new Vector3();
  const jitter = (amount: number) => (random() - 0.5) * 2 * amount;
  const base = new Color(tint);
  const place = { at: [0, center, 0] as [number, number, number], scale: [r, r, r] as [number, number, number], rough: 0.55 };
  const baby = style === 'tuft';

  const rows: Vector3[][] = [];
  const CAP_ROWS = 18;
  for (let i = 0; i <= CAP_ROWS; i++) {
    const row: Vector3[] = [];
    for (let j = 0; j < 56; j++) {
      const a = -Math.PI + (j / 56) * Math.PI * 2;
      const angle = Math.max(0.001, (i / CAP_ROWS) * hairline(a));
      const d = polar(a, angle);
      const depth = smoothstep(0, 0.12, hairline(a) - angle);
      row.push(surfacePoint(head, origin, d, new Vector3()).addScaledVector(d, lerp(-0.012, baby ? 0.016 : 0.045, depth)));
    }
    rows.push(row);
  }
  const capTint = base.clone().multiplyScalar(baby ? 0.95 : 0.62);
  parts.add(bone, loft(rows), () => capTint, place);

  const shade = new Color();
  const addLock = (lock: Lock, tone = 1) => {
    const path = growLock(head, lock);
    const vary = tone * (0.82 + random() * 0.34);
    const geometry = strand(path, {
      width: (t) => lock.width * Math.min(1, 0.55 + t * 2) * (1 - t ** 3) ** 0.7,
      thickness: (t) => lock.width * 0.42 * Math.min(1, 0.6 + t * 2) * (1 - t ** 3),
      out: (p) => new Vector3(p.x, p.y - 0.1, p.z - 0.05).normalize(),
      soft: 0.6,
    });
    const count = geometry.getAttribute('position').count;
    const sides = count / path.length;
    const along = new Float32Array(count).map((_, i) => Math.floor(i / sides) / (path.length - 1));
    const index = geometry.getIndex()!;
    let vertex = 0;
    parts.add(bone, geometry, () => {
      const t = along[index.getX(vertex++)]!;
      return shade.copy(base).multiplyScalar(vary * lerp(0.68, 1.12, smoothstep(0, 0.7, t)));
    }, place);
  };

  /** Spreads roots evenly on the scalp. */
  const roots = (count: number, make: (p: Vector3, azimuth: number, edge: number) => Lock | null) => {
    const total = Math.round(count * 1.75);
    for (let i = 0; i < total; i++) {
      const azimuth = ((i * 2.39996) % (Math.PI * 2)) - Math.PI + jitter(0.06);
      const angle = Math.acos(1 - ((i + 0.5) / total) * 1.66) + jitter(0.04);
      const edge = hairline(azimuth) - angle;
      if (edge < 0.015) continue;
      const p = surfacePoint(head, origin, polar(azimuth, angle), new Vector3());
      const lock = make(p, azimuth, edge);
      if (lock) addLock(lock);
    }
  };

  const vector = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();

  if (style === 'short' || style === 'swoop') {
    const long = style === 'swoop';
    const side = random() < 0.5 ? -1 : 1;
    roots(long ? 250 : 270, (p) => {
      const top = smoothstep(0.3, 0.72, p.y);
      const front = smoothstep(-0.1, -0.6, p.z) * top;
      const wander = jitter(0.25);
      return {
        root: p,
        length: lerp(0.24, long ? 0.62 : 0.4, top) * (0.85 + random() * 0.3),
        lift: lerp(0.05, long ? 0.15 : 0.1, top) + front * 0.05,
        width: lerp(0.065, 0.09, top) * (0.8 + random() * 0.4),
        flow: (q) => {
          const t = smoothstep(0.35, 0.75, q.y);
          return vector(lerp(q.x * 0.1, side * (long ? 1 : 0.6) + wander, t), lerp(-1, front * 0.45, t), lerp(q.z < -0.2 ? 0.55 : 0.1, long ? -0.35 : -0.75, t) + wander * 0.3);
        },
      };
    });
  } else if (style === 'bob' || style === 'long') {
    const part = 0.16 * (random() < 0.5 ? -1 : 1);
    const end = style === 'long' ? -1.2 : -0.72;
    roots(230, (p) => {
      const side = p.x > part * (p.y > 0.4 ? 1 : 0) ? 1 : -1;
      const back = smoothstep(-0.2, 0.5, p.z);
      const reach = Math.max(0.3, (p.y - end) * (1.1 + smoothstep(0.4, 1, p.y) * 0.25)) * (0.92 + random() * 0.14);
      return {
        root: p,
        length: reach,
        lift: 0.075 + random() * 0.06,
        width: 0.115 + random() * 0.05,
        flow: (q) => {
          const top = smoothstep(0.35, 0.8, q.y) * smoothstep(0.78, 0.45, Math.hypot(q.x, Math.max(0, q.z) * 0.9));
          const tuck = style === 'bob' ? smoothstep(-0.35, -0.7, q.y) : 0;
          const frame = q.z < -0.15 ? 0.55 * smoothstep(0.7, 0.1, q.y) * smoothstep(-0.7, 0, q.y) : 0;
          return vector(side * lerp(0.06, 0.95, top) - side * tuck * 0.55, lerp(-1, -0.25, top), lerp(frame, back * 0.6 + 0.08, top));
        },
      };
    });
  } else if (style === 'ponytail' || style === 'bun') {
    const bun = style === 'bun';
    const tie = bun ? new Vector3(0, 0.82, 0.78) : new Vector3(0, 0.38, 1.1);
    roots(210, (p) => {
      const away = p.distanceTo(tie);
      return {
        root: p,
        length: Math.min(1.7, away * 1.12),
        lift: 0.05 + random() * 0.03,
        width: (0.07 + random() * 0.025) * Math.min(1, 0.5 + away),
        flow: (q) => {
          const to = tie.clone().sub(q);
          return to.lengthSq() < 0.004 ? vector(0, 0, 1) : to.normalize();
        },
      };
    });
    if (bun) {
      const middle = tie.clone().addScaledVector(vector(0, 0.7, 0.7), 0.16);
      const axis = vector(0, 0.7, 0.7);
      const [u, v] = [new Vector3(1, 0, 0), new Vector3().crossVectors(axis, new Vector3(1, 0, 0))];
      const bunShape: Sdf = (x, y, z) => Math.hypot(x - middle.x, y - middle.y, z - middle.z) - 0.27;
      for (let i = 0; i < 34; i++) {
        const a = random() * Math.PI * 2;
        const height = jitter(0.9);
        const ring = Math.sqrt(1 - height * height);
        const root = middle.clone().addScaledVector(axis, height * 0.27).addScaledVector(u, Math.cos(a) * ring * 0.27).addScaledVector(v, Math.sin(a) * ring * 0.27);
        const tilt = jitter(0.35);
        const path = growLock(bunShape, { root, length: 0.65, lift: 0.035, width: 0.08, flow: (q) => new Vector3().crossVectors(axis, q.clone().sub(middle)).normalize().addScaledVector(axis, tilt).normalize() });
        const tone = 0.75 + random() * 0.4;
        parts.add(bone, strand(path, { width: (t) => 0.085 * (1 - t ** 3) + 0.01, thickness: () => 0.045, out: (q) => q.clone().sub(middle).normalize(), soft: 0.4 }), () => shade.copy(base).multiplyScalar(tone), place);
      }
      const core = Array.from({ length: 9 }, (_, i) => Array.from({ length: 14 }, (_, j) => polar((j / 14) * Math.PI * 2, 0.01 + (i / 8) * 3.12).multiplyScalar(0.26).add(middle)));
      parts.add(bone, loft(core), () => capTint, place);
    } else {
      for (let i = 0; i < 46; i++) {
        const a = random() * Math.PI * 2;
        const ring = Math.sqrt(random()) * 0.09;
        const out = 0.45 + jitter(0.18);
        const spread = Math.cos(a) * 0.16 + jitter(0.05);
        addLock({
          root: tie.clone().add(new Vector3(Math.cos(a) * ring, Math.sin(a) * ring, 0.02)),
          length: 1.15 + random() * 0.3, lift: 0.06, width: 0.075 + random() * 0.03,
          flow: (q) => vector(spread * smoothstep(-0.75, -0.2, q.y), -1, out * smoothstep(-0.1, 0.42, q.y) - 0.1),
        });
      }
    }
  } else if (style === 'curls') {
    roots(250, (p) => ({
      root: p,
      length: 0.34 + random() * 0.14,
      lift: 0.13 + random() * 0.09,
      width: 0.05 + random() * 0.015,
      curl: { radius: 0.05 + random() * 0.02, turns: 1.3 + random() * 0.7, phase: random() * 6.28 },
      flow: (q) => vector(q.x * 0.7 + jitter(0.3), lerp(-0.7, 0.1, smoothstep(0.2, 0.9, q.y)), (q.y > 0.5 ? -0.35 : 0.1) + q.z * 0.4 + jitter(0.3)),
    }));
  } else {
    roots(120, (p) => ({
      root: p,
      length: 0.2 + random() * 0.1 + smoothstep(0.75, 1, p.y) * 0.12,
      lift: 0.022 + smoothstep(0.8, 1, p.y) * 0.05,
      width: 0.045,
      flow: (q) => vector(q.x * 0.5 + 0.15, q.y > 0.6 ? 0 : -0.8, q.y > 0.6 ? -0.8 : 0.1),
    }));
  }
}
