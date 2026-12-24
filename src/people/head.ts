import { BufferGeometry, Color, Vector3 } from 'three';
import { SKIN_HEX } from '../core/appearance';
import { ball, dome, ring, tube, type PartList } from './geometry';
import { addFacialHair, facialShade } from './facial-hair';
import { addHair, lockAdder } from './hair';
import { seeded, type Look } from './look';
import { carve, ellipsoid, gradient, join, lerp, loft, polar, rod, smoothstep, strand, surfacePoint, type Sdf } from './sculpt';

/** Height of the eyes above the head bone, as a fraction of the head radius. */
export const EYE_HEIGHT = 0.95;
export const EYE_DEPTH = 0.612;

/** The center of the head above the head bone, as a fraction of the head radius. */
export const HEAD_CENTER = 0.98;

/** The linear green value of the light skin tone. Darker tones have proportionally darker lips and shadows. */
const LIGHT_SKIN_GREEN = new Color(SKIN_HEX.light).g;

const EYE_X = 0.3;
/** The width of an eye relative to its height. */
const EYE_WIDTH = 1.17;
const EYE_Y = EYE_HEIGHT - HEAD_CENTER;
const MOUTH_Y = -0.53;
/** How much the corners of the mouth are above its middle. */
const SMILE = 0.055;

export interface FaceShape {
  /** 0 for an adult, 0.4 for a teenager, 0.8 for a child, and 1 for a baby. */
  youth: number;
  female: boolean;
}

/** The surface of the head without the eyes and the ears, in units of the head radius. The face points to -Z. */
export function headShape({ youth, female }: FaceShape): Sdf {
  const strong = female ? 0 : 1 - youth;
  const cranium = ellipsoid(0, 0.2, 0.1, 0.77, 0.82, 0.92);
  const face = ellipsoid(0, -0.28, -0.28, lerp(0.58, 0.64, youth), 0.7, 0.52);
  const chinY = lerp(-0.86, -0.8, youth);
  const chin = rod([-0.09 - strong * 0.05, chinY, -0.62], [0.09 + strong * 0.05, chinY, -0.62], 0.14);
  const cheek = ellipsoid(0.35, lerp(-0.26, -0.36, youth), -0.52, 0.24, 0.24, lerp(0.25, 0.28, youth));
  const jaw = ellipsoid(0.43, -0.6, -0.12, 0.14 + strong * 0.05, 0.2, 0.26);
  const brow = rod([-0.3, 0.17, -0.7], [0.3, 0.17, -0.7], 0.09 + strong * 0.03);
  const socket = ellipsoid(EYE_X, EYE_Y, -0.98, 0.23, 0.15, 0.2);
  const tipZ = lerp(-0.99, -0.9, youth);
  const nose = rod([0, lerp(0.1, 0.02, youth), -0.76], [0, -0.24, tipZ], 0.045, lerp(0.078, 0.082, youth));
  const wing = ellipsoid(0.085, -0.265, tipZ + 0.09, 0.06, 0.055, 0.085);
  const muzzle = ellipsoid(0, -0.5, -0.6, 0.29, 0.23, 0.235);
  const upperLip = rod([0.03, MOUTH_Y + 0.034, -0.83], [0.19, MOUTH_Y + 0.045, -0.765], 0.036, 0.014);
  const lowerLip = rod([0, MOUTH_Y - 0.045, -0.825], [0.14, MOUTH_Y - 0.012, -0.775], 0.043, 0.02);
  return (px, y, z) => {
    const x = Math.abs(px);
    let d = join(cranium(x, y, z), face(x, y, z), 0.3);
    d = join(d, chin(px, y, z), 0.2);
    d = join(d, jaw(x, y, z), 0.25);
    d = join(d, cheek(x, y, z), 0.2);
    d = join(d, brow(px, y, z), 0.14);
    d = carve(d, socket(x, y, z), 0.14);
    d = join(d, muzzle(px, y, z), 0.16);
    d = join(d, nose(px, y, z), 0.1);
    d = join(d, wing(x, y, z), 0.05);
    d = join(d, upperLip(x, y, z), 0.03);
    return join(d, lowerLip(x, y, z), 0.03);
  };
}

/** Makes the skin mesh. The vertices are closer together on the face. */
function skin(shape: Sdf): BufferGeometry {
  const columns = 112;
  const rows = 88;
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
  return loft(points, normals);
}

/**
 * Adds the head with its face to `parts`. The origin of the head bone is at the bottom of the head.
 * `lids` is a bone at the height of the eyes; a negative X rotation of it closes the eyes.
 */
export function buildHead(parts: PartList, bone: number, lids: number, r: number, look: Look, face: FaceShape, seed: number) {
  const shape = headShape(face);
  const place = { at: [0, r * HEAD_CENTER, 0] as [number, number, number], scale: [r, r, r] as [number, number, number] };
  const base = new Color(look.skin);
  const depth = Math.min(1, (base.g / LIGHT_SKIN_GREEN) ** 0.65);
  const toward = (hex: number, share: number) => base.clone().lerp(new Color(hex).multiplyScalar(depth), share);
  const blush = toward(0xd4574c, 0.42);
  const shadow = toward(0x8a4a3a, 0.35);
  const lip = toward(face.female ? 0xb23b48 : 0xa84a48, face.female ? 0.62 : 0.42);
  const whisker = new Color(look.hair).multiplyScalar(0.7);
  const tint = new Color();
  const near = (x: number, y: number, cx: number, cy: number, size: number) => 1 - smoothstep(0.2, 1, Math.hypot(x - cx, y - cy) / size);

  parts.add(bone, skin(shape), (world) => {
    const [x, y, z] = [Math.abs(world.x) / r, world.y / r - HEAD_CENTER, world.z / r];
    tint.copy(base);
    const whiskers = facialShade(look.facialHair, x, y, z);
    if (z > -0.3) return tint.lerp(whisker, whiskers);
    tint.lerp(blush, near(x, y, 0.4, -0.28, 0.32) * 0.6 + near(x, y, 0, -0.24, 0.15) * 0.45);
    tint.lerp(shadow, near(x, y * 1.2, EYE_X, EYE_Y * 1.2, 0.27) * 0.4);
    const across = 1 - (x / 0.225) ** 2;
    const smile = MOUTH_Y + SMILE * (x / 0.225) ** 2;
    const inside = across > 0 ? smoothstep(-0.012, 0.014, y > smile ? 0.06 * across - (y - smile) : 0.078 * across - (smile - y)) : 0;
    return tint.lerp(whisker, whiskers).lerp(lip, inside);
  }, { ...place, rough: 0.58 });

  const onFace = (x: number, y: number, lift: number) => {
    const p = surfacePoint(shape, new Vector3(x, y, 0), new Vector3(0, 0, -1), new Vector3());
    return p.addScaledVector(gradient(shape, p, new Vector3()), lift);
  };
  const outward = (p: Vector3) => gradient(shape, p, new Vector3());

  const mouth = Array.from({ length: 15 }, (_, i) => {
    const x = ((i / 14) * 2 - 1) * 0.235;
    return onFace(x, MOUTH_Y + SMILE * (x / 0.225) ** 2, 0.002);
  });
  const mouthTint = lip.clone().multiplyScalar(0.36);
  parts.add(bone, strand(mouth, { width: (t) => 0.009 * Math.sin(Math.PI * t) ** 0.5, thickness: () => 0.006, out: outward }), () => mouthTint, place);

  const er = lerp(0.162, 0.182, face.youth);
  const iris = new Color(look.iris);
  const white = new Color(0xf1ece6);
  const eyeTint = (angle: number) => {
    if (angle < 0.24) return tint.setHex(0x0b0908);
    if (angle < 0.6) return tint.copy(iris).multiplyScalar(angle > 0.52 ? 0.45 : lerp(0.9, 1.7, (angle - 0.24) / 0.28));
    return tint.copy(white).multiplyScalar(lerp(1, 0.72, smoothstep(0.7, 1.4, angle)));
  };
  const brows = new Color(look.hair).multiplyScalar(0.75);
  const lidTint = base.clone().lerp(shadow, 0.32);
  const dark = new Color(look.hair).multiplyScalar(0.3);
  const upperTilt = face.female || face.youth > 0.5 ? 0.42 : 0.33;
  for (const s of [-1, 1]) {
    const x = s * EYE_X;
    const eye = new Vector3(x * r, (HEAD_CENTER + EYE_Y) * r, -EYE_DEPTH * r);
    parts.add(bone, dome(er * r, () => 1.7, 36, 34).rotateX(-Math.PI / 2), (p) => {
      const d = p.clone().sub(eye).divideScalar(er * r);
      return eyeTint(d.z > 0 ? 1.5 : Math.asin(Math.min(1, Math.hypot(d.x, d.y))));
    }, { at: [eye.x, eye.y, eye.z], scale: [EYE_WIDTH, 1, 1], rough: 0.12 });
    parts.add(bone, ball(er * r * 0.1, 8), 0xffffff, { at: [eye.x + er * r * 0.17, eye.y + er * r * 0.2, eye.z - er * r * 0.95], rough: 0.1 });

    const lidRadius = er * r * 1.07;
    const upper = dome(lidRadius, () => 1.5, 32, 12).rotateX(upperTilt);
    parts.add(lids, upper, () => lidTint, { at: [x * r, 0, 0], scale: [EYE_WIDTH, 1, 1], rough: 0.6 });
    const lower = dome(lidRadius * 0.985, () => 1.5, 32, 12).rotateX(Math.PI - 0.3);
    parts.add(bone, lower, () => lidTint, { at: [eye.x, eye.y, eye.z], scale: [EYE_WIDTH, 1, 1], rough: 0.6 });
    const edge = Array.from({ length: 17 }, (_, i) => polar(((i / 16) * 2 - 1) * 1.25, 1.5).multiplyScalar(lidRadius * 1.01).applyAxisAngle(new Vector3(1, 0, 0), upperTilt));
    const lash = er * r * (face.female ? 0.085 : 0.05);
    parts.add(lids, strand(edge, { width: (t) => lash * Math.sin(Math.PI * t) ** 0.4, thickness: () => lash * 0.9, out: (p) => p.clone().normalize() }), () => dark, { at: [x * r, 0, 0], scale: [EYE_WIDTH, 1, 1] });

    const arch = face.female ? 0.055 : 0.03;
    const brow = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return onFace(s * lerp(0.13, 0.47, t), 0.205 + arch * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.045 * t * t, 0.012);
    });
    const thick = (face.female ? 0.034 : 0.042) * lerp(1, 0.75, face.youth);
    parts.add(bone, strand(s > 0 ? brow : brow.reverse(), {
      width: (t) => thick * Math.min(1, 0.55 + Math.sin(Math.PI * t) * 0.8) * ((s > 0 ? t : 1 - t) > 0.9 ? 0.5 : 1), thickness: () => 0.02, out: outward, soft: 0.6,
    }), () => brows, place);

    const ear = [s * r * 0.79, r * (HEAD_CENTER - 0.07), r * 0.12] as [number, number, number];
    const turn = [-0.12, s * 0.35, s * -0.1] as [number, number, number];
    const earTint = base.clone().lerp(blush, 0.35);
    parts.add(bone, ball(r * 0.2, 18), () => earTint, { at: ear, turn, scale: [0.28, 1.05, 0.66], rough: 0.6 });
    parts.add(bone, ring(r * 0.165, r * 0.034).rotateY(Math.PI / 2), () => earTint, { at: [ear[0] + s * r * 0.035, ear[1] + r * 0.02, ear[2]], turn, scale: [1, 1.15, 0.72], rough: 0.6 });
    parts.add(bone, ball(r * 0.085, 10), () => shadow, { at: [ear[0] + s * r * 0.045, ear[1], ear[2] - r * 0.02], turn, scale: [0.25, 1.2, 0.8], rough: 0.7 });
  }

  parts.add(bone, tube(r * 0.42, r * 0.5, r * 0.8), look.skin, { at: [0, r * 0.05, r * 0.12], rough: 0.62 });
  if (look.style !== 'bald') addHair(parts, bone, shape, r, r * HEAD_CENTER, look.style, look.hair, seeded(seed));
  const random = seeded(seed + 1);
  addFacialHair(lockAdder(parts, bone, shape, new Color(look.hair).multiplyScalar(0.85), { ...place, rough: 0.6 }, random), shape, look.facialHair, random);
}
