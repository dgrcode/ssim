import { CylinderGeometry, Color, Euler, Quaternion, Vector3, type BufferGeometry } from 'three';
import { SKIN_HEX } from '../core/appearance';
import { earShape, EYE_WIDTH, EYE_Y, EYE_Z, eyeEdges, eyeOpening, facePlan, headShape, type FacePlan, type FaceShape } from './face-shape';
import { addFacialHair, beardArea, facialShade } from './facial-hair';
import { ball, dome, type PartList } from './geometry';
import { addHair, hairEdge, lockAdder } from './hair';
import { seeded, type Look } from './look';
import { HAIR, SKIN } from './paint';
import { clip, gradient, lerp, loft, polar, smoothstep, strand, surfacePoint, type Sdf } from './sculpt';

/** The center of the head above the head bone, as a fraction of the head radius. */
export const HEAD_CENTER = 0.98;
/** Height of the eyes above the head bone, as a fraction of the head radius. */
export const EYE_HEIGHT = HEAD_CENTER + EYE_Y;
export const EYE_DEPTH = -EYE_Z;

/** The linear green value of the light skin tone. Darker tones have proportionally darker lips and shadows. */
const LIGHT_SKIN_GREEN = new Color(SKIN_HEX.light).g;

/** Makes the skin mesh with openings for the eyes. The vertices are closer together on the face. */
function skin(shape: Sdf, plan: FacePlan): BufferGeometry {
  const columns = 152;
  const rows = 128;
  const origin = new Vector3(0, -0.08, 0);
  const points: Vector3[][] = [];
  const normals: Vector3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const angle = Math.min(Math.PI - 0.002, Math.max(0.002, Math.PI * (v + 0.075 * Math.sin(v * Math.PI * 2))));
    const row: Vector3[] = [];
    for (let j = 0; j < columns; j++) {
      const u = (j / columns) * 2 - 1;
      row.push(surfacePoint(shape, origin, polar(Math.PI * (0.4 * u + 0.6 * u ** 3), angle), new Vector3()));
    }
    points.push(row);
    normals.push(row.map((p) => gradient(shape, p, new Vector3())));
  }
  return clip(loft(points, normals), points.flat().map((p) => (p.z > -0.4 ? 1 : -eyeOpening(plan, Math.abs(p.x), p.y))));
}

/** From 0 to 1: how much the surface near a point keeps light away from it. */
function hollow(shape: Sdf, p: Vector3, n: Vector3): number {
  let sum = 0;
  for (const [far, share] of [[0.05, 0.3], [0.13, 0.4], [0.28, 0.3]] as const) sum += share * Math.max(0, 1 - shape(p.x + n.x * far, p.y + n.y * far, p.z + n.z * far) / far);
  return Math.min(1, sum);
}

/**
 * Adds the head with its face to `parts`. The origin of the head bone is at the bottom of the head.
 * `lids` is a bone at the height of the eyes; a negative X rotation of it closes the eyes.
 */
export function buildHead(parts: PartList, bone: number, lids: number, r: number, look: Look, face: FaceShape, seed: number) {
  const shape = headShape(face);
  const plan = facePlan(face);
  const { eye, opening, mouth } = plan;
  const { youth, female } = face;
  const place = { at: [0, r * HEAD_CENTER, 0] as [number, number, number], scale: [r, r, r] as [number, number, number] };
  const base = new Color(look.skin);
  const depth = Math.min(1, (base.g / LIGHT_SKIN_GREEN) ** 0.65);
  const toward = (hex: number, share: number) => base.clone().lerp(new Color(hex).multiplyScalar(depth), share);
  const blush = toward(0xc8402f, 0.42);
  const cool = toward(0x5c5f8c, 0.4);
  const glow = base.clone().lerp(new Color(0xffe2b8), 0.35);
  const lip = toward(female ? 0x9c2f3c : 0x96453f, female ? 0.68 : 0.45);
  const beardShade = toward(0x6d6a70, 0.35);
  const whisker = look.facialHair === 'stubble' ? base.clone().lerp(new Color(look.hair), 0.4).multiplyScalar(0.42) : new Color(look.hair).multiplyScalar(0.7);
  const hairTint = new Color(look.hair).multiplyScalar(0.6);
  const tint = new Color();
  const normal = new Vector3();
  const local = new Vector3();
  const near = (x: number, y: number, cx: number, cy: number, size: number) => 1 - smoothstep(0.1, 1, Math.hypot(x - cx, y - cy) / size);
  /** Darkens a color in a hollow. Red light goes deeper into the skin, so the shadows are warm. */
  const shadeHollow = (color: Color, amount: number) => {
    color.r *= 1 - 0.42 * amount;
    color.g *= 1 - 0.62 * amount;
    color.b *= 1 - 0.66 * amount;
    return color;
  };
  const browLine = (t: number): [number, number] => [lerp(0.115, 0.475, t) + (eye.x - 0.3), plan.brow + (female ? 0.055 : 0.04) * Math.sin(Math.PI * Math.min(1, t * 0.95)) - 0.03 * t * t - 0.022 * (1 - t) ** 3];

  parts.add(bone, skin(shape, plan), (world) => {
    local.set(world.x / r, world.y / r - HEAD_CENTER, world.z / r);
    const [x, y, z] = [Math.abs(local.x), local.y, local.z];
    tint.copy(base);
    if (look.style !== 'bald') tint.lerp(hairTint, 0.8 * smoothstep(-0.07, 0.05, hairEdge(local)));
    const whiskers = facialShade(look.facialHair, x, y, z);
    const dim = hollow(shape, local, gradient(shape, local, normal));
    if (z > -0.3) return shadeHollow(tint.lerp(whisker, whiskers), dim * 0.8);
    tint.lerp(blush, near(x, y, 0.38, -0.24, 0.27) * 0.7 + near(x, y, 0, -0.27, 0.14) * 0.75 + near(x, y, 0, plan.mouth.y - 0.3, 0.16) * 0.25);
    tint.lerp(cool, 0.55 * near(x, y, 0.5, -0.48, 0.26) + 0.45 * near(x, y, eye.x, eye.y + 0.085, 0.19) + 0.3 * near(x, y, eye.x - 0.02, eye.y - 0.1, 0.13) + 0.4 * smoothstep(-0.7, -0.95, y));
    tint.lerp(glow, 0.55 * near(x, y, 0.4, -0.12, 0.14) + 0.6 * smoothstep(0.035, 0.01, x) * smoothstep(-0.33, -0.2, y) * smoothstep(0.12, 0, y) + 0.35 * near(x, y, 0.14, 0.38, 0.28));
    if (look.style !== 'bald') shadeHollow(tint, 0.7 * smoothstep(-0.17, -0.05, hairEdge(local)));
    if (!female && youth < 0.3) tint.lerp(beardShade, 0.3 * beardArea(x, y, z));
    const t = (x - 0.115 - (eye.x - 0.3)) / 0.36;
    if (t > -0.05 && t < 1.05) tint.lerp(hairTint, 0.42 * (1 - youth * 0.4) * smoothstep(0.04, 0.012, Math.abs(y - browLine(t)[1])) * smoothstep(-0.05, 0.12, t) * smoothstep(1.05, 0.8, t));
    const u = x / mouth.half;
    const line = mouth.y + mouth.smile * u * u;
    const across = Math.max(0, 1 - u * u);
    const bow = 0.068 * across ** 0.8 - 0.012 * Math.exp(-((x / 0.025) ** 2));
    const inside = u < 1 ? smoothstep(-0.014, 0.014, y > line ? bow - (y - line) : 0.09 * across ** 0.7 - (line - y)) : 0;
    tint.lerp(whisker, whiskers).lerp(lip, inside * 0.95);
    if (y < line) tint.lerp(glow, 0.35 * inside * near(x, y, 0.05, line - 0.05, 0.06));
    const nostril = Math.hypot((x - plan.nostril.x) / 0.03, (y - plan.nostril.y) / 0.022);
    return shadeHollow(tint, dim).multiplyScalar(1 - 0.72 * smoothstep(1.3, 0.6, nostril) * smoothstep(-0.25, -0.6, normal.y));
  }, { ...place, rough: SKIN + 0.52 });

  const onFace = (x: number, y: number, lift: number) => {
    const p = surfacePoint(shape, new Vector3(x, y, 0), new Vector3(0, 0, -1), new Vector3());
    return p.addScaledVector(gradient(shape, p, new Vector3()), lift);
  };
  const outward = (p: Vector3) => gradient(shape, p, new Vector3());

  const lips = Array.from({ length: 17 }, (_, i) => {
    const u = (i / 16) * 2 - 1;
    return onFace(u * mouth.half, mouth.y + mouth.smile * u * u, 0.002);
  });
  const mouthTint = shadeHollow(lip.clone(), 0.95);
  parts.add(bone, strand(lips, { width: (t) => 0.011 * Math.sin(Math.PI * t) ** 0.6, thickness: () => 0.007, out: outward }), () => mouthTint, place);

  const iris = new Color(look.iris);
  /** Real eyes have a warm ring around the pupil. */
  const amber = new Color(0x8a6030);
  const white = new Color(0xe9e0d9);
  const irisSize = lerp(0.5, 0.57, youth);
  const pupil = irisSize * 0.38;
  const eyeTint = (angle: number, turn: number, height: number) => {
    if (angle < pupil) tint.setHex(0x080606);
    else if (angle < irisSize) {
      const t = (angle - pupil) / (irisSize - pupil);
      const streak = 0.85 + 0.15 * Math.sin(turn * 13) * Math.sin(turn * 7 + 1) + 0.1 * Math.sin(turn * 29);
      tint.copy(iris).lerp(amber, 0.5 * smoothstep(0.6, 0.05, t + 0.12 * Math.sin(turn * 9))).multiplyScalar(streak * lerp(1.25, 0.95, t) * lerp(1, 0.35, smoothstep(0.72, 1, t)));
    } else tint.copy(white).lerp(blush, 0.22 * smoothstep(0.8, 1.3, angle));
    return tint.multiplyScalar(lerp(1, 0.5, smoothstep(0.1, 0.5, height)));
  };
  const er = eye.radius;
  const brows = new Color(look.hair).multiplyScalar(0.7);
  const lidTint = shadeHollow(base.clone().lerp(blush, 0.25), 0.18);
  const rimTint = shadeHollow(base.clone().lerp(blush, 0.6), 0.12);
  const dark = new Color(look.hair).multiplyScalar(0.25);
  const ear = loft(...(() => {
    const points = Array.from({ length: 25 }, (_, i) => Array.from({ length: 28 }, (_, j) => surfacePoint(earShape, new Vector3(-0.012, 0, 0), polar((j / 28) * Math.PI * 2, 0.002 + (i / 24) * (Math.PI - 0.004)), new Vector3())));
    return [points, points.map((row) => row.map((p) => gradient(earShape, p, new Vector3())))] as const;
  })());

  for (const s of [-1, 1]) {
    const middle = new Vector3(s * eye.x * r, (HEAD_CENTER + eye.y) * r, eye.z * r);
    parts.add(bone, dome(er * r, () => 1.4, 40, 36).rotateX(-Math.PI / 2), (p) => {
      const d = p.clone().sub(middle).divideScalar(er * r);
      d.x /= EYE_WIDTH;
      return eyeTint(d.z > 0 ? 1.4 : Math.asin(Math.min(1, Math.hypot(d.x, d.y))), Math.atan2(d.y, d.x), d.y);
    }, { at: [middle.x, middle.y, middle.z], scale: [EYE_WIDTH, 1, 1], rough: 0.08 });
    parts.add(bone, ball(r, 20), () => rimTint, { at: [middle.x - s * 0.045 * r, middle.y, middle.z], scale: [0.165, er * 0.9, 0.12], rough: SKIN + 0.4 });
    parts.add(bone, ball(er * r * 0.075, 8), 0xffffff, { at: [middle.x + er * r * 0.16, middle.y + er * r * 0.2, middle.z - er * r * 0.93], rough: 0.1 });

    // The blink turns this lid down from its place behind the skin.
    parts.add(lids, dome(er * r * 1.035, () => 1.5, 28, 12).rotateX(0.6), () => lidTint, { at: [s * eye.x * r, 0, 0], scale: [EYE_WIDTH, 1, 1], rough: SKIN + 0.55 });

    /** A point on the edge of the eye opening. `out` is the distance from the center of the eyeball, relative to its radius. */
    const onEdge = (u: number, upper: boolean, out: number) => {
      const y = eyeEdges(plan, u)[upper ? 0 : 1];
      const [dx, dy] = [(u * opening.half) / EYE_WIDTH, y - eye.y];
      const back = Math.sqrt(Math.max(0.0004, (er * out) ** 2 - dx * dx - dy * dy));
      return new Vector3(s * (eye.x + u * opening.half), y, eye.z - back);
    };
    const edge = (upper: boolean, out: number) => Array.from({ length: 19 }, (_, i) => onEdge(s * ((i / 18) * 2 - 1), upper, lerp(1.03, out, smoothstep(-1, -0.45, s * ((i / 18) * 2 - 1)))));
    const fromEye = (p: Vector3) => p.clone().sub(new Vector3(s * eye.x, eye.y, eye.z)).normalize();
    for (const upper of [false, true]) parts.add(bone, strand(edge(upper, 1.045), { width: () => 0.011, thickness: () => 0.009, out: fromEye }), () => rimTint, { ...place, rough: SKIN + 0.4 });
    const lash = female ? 0.017 : 0.011;
    parts.add(bone, strand(edge(true, 1.1), { width: (t) => lash * Math.sin(Math.PI * t) ** 0.4, thickness: (t) => lash * Math.sin(Math.PI * t) ** 0.4, out: fromEye }), () => dark, place);
    if (female) {
      const wing = [onEdge(0.7, true, 1.1), onEdge(0.96, true, 1.1), onEdge(0.96, true, 1.1).add(new Vector3(s * 0.045, 0.03, 0.02))];
      parts.add(bone, strand(wing, { width: (t) => 0.014 * (1 - t), thickness: (t) => 0.012 * (1 - t), out: fromEye }), () => dark, place);
    }
    const corner = onEdge(-0.93, false, 1.0);
    parts.add(bone, ball(0.016, 8), () => rimTint, { at: [corner.x * r, (corner.y + 0.004 + HEAD_CENTER) * r, (corner.z + 0.004) * r], scale: [r, r, r], rough: 0.2 });

    const thick = lerp(female ? 0.03 : 0.042, 0.026, youth);
    const brow = Array.from({ length: 12 }, (_, k) => {
      const [x, y] = browLine(k / 11);
      return onFace(s * x, y, 0.006);
    });
    parts.add(bone, strand(brow, { width: (t) => thick * smoothstep(-0.12, 0.16, t) * (1 - smoothstep(0.3, 1.02, t) * 0.88), thickness: (t) => 0.017 * (1 - t * 0.6), out: outward, sides: 6, soft: 0.6 }), () => brows, { ...place, rough: HAIR + 0.7 });

    const side = surfacePoint(shape, new Vector3(0, -0.1, 0.1), new Vector3(s, 0, 0), new Vector3());
    const earGeometry = ear.clone();
    if (s < 0) {
      earGeometry.scale(-1, 1, 1);
      const index = earGeometry.index!;
      for (let i = 0; i < index.count; i += 3) {
        const first = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, first);
      }
    }
    const earMiddle = new Vector3((side.x + s * 0.03) * r, (HEAD_CENTER - 0.08) * r, 0.1 * r);
    const turn = new Euler(-0.15, s * -0.42, s * -0.08);
    const back = new Quaternion().setFromEuler(turn).invert();
    const earTint = base.clone().lerp(blush, 0.45);
    const size = lerp(1, 1.08, youth);
    parts.add(bone, earGeometry, (world) => {
      local.copy(world).sub(earMiddle).applyQuaternion(back).divideScalar(r * size);
      local.x *= s;
      return shadeHollow(tint.copy(earTint), hollow(earShape, local, gradient(earShape, local, normal)));
    }, { at: [earMiddle.x, earMiddle.y, earMiddle.z], turn: [turn.x, turn.y, turn.z], scale: [r * size, r * size, r * size], rough: SKIN + 0.5 });
  }

  const thin = lerp(female ? 0.4 : 0.46, 0.38, youth);
  parts.add(bone, new CylinderGeometry(r * thin, r * (thin + 0.07), r * 0.9, 28, 8, true), (p) => shadeHollow(tint.copy(base), 0.9 * smoothstep(0.02, 0.2, p.y / r)), { at: [0, r * 0.0, r * 0.14], turn: [-0.16, 0, 0], rough: SKIN + 0.55 });
  if (look.style !== 'bald') addHair(parts, bone, shape, r, r * HEAD_CENTER, look.style, look.hair, seeded(seed));
  const whiskerRandom = seeded(seed + 1);
  addFacialHair(lockAdder(parts, bone, shape, new Color(look.hair).multiplyScalar(0.85), { ...place, rough: HAIR + 0.7 }, whiskerRandom), shape, look.facialHair, whiskerRandom);
}
