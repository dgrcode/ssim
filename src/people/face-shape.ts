import { Vector3 } from 'three';
import { seeded } from './look';
import { carve, ellipsoid, gradient, join, lerp, rod, smoothstep, surfacePoint, type Sdf } from './sculpt';

// All lengths are in units of the head radius. The origin is the center of the head, and the face points to -Z.

/** The small differences between the faces of two people. Each value is from -1 to 1, and 0 is the average. */
export interface FaceTraits {
  width: number;
  jaw: number;
  chin: number;
  noseWidth: number;
  noseLength: number;
  noseTip: number;
  lips: number;
  mouth: number;
  eyeSpace: number;
  eyeOpen: number;
  eyeTilt: number;
  brow: number;
  cheek: number;
}

const TRAITS = ['width', 'jaw', 'chin', 'noseWidth', 'noseLength', 'noseTip', 'lips', 'mouth', 'eyeSpace', 'eyeOpen', 'eyeTilt', 'brow', 'cheek'] as const;

export interface FaceShape {
  /** 0 for an adult, 0.4 for a teenager, 0.8 for a child, and 1 for a baby. */
  youth: number;
  female: boolean;
  /** `undefined` is an average face. */
  traits?: FaceTraits;
}

const AVERAGE = Object.fromEntries(TRAITS.map((name) => [name, 0])) as unknown as FaceTraits;

/** The traits of one person. Values near the average are more frequent. */
export function faceTraits(seed: number): FaceTraits {
  const random = seeded(seed);
  return Object.fromEntries(TRAITS.map((name) => [name, random() + random() - 1])) as unknown as FaceTraits;
}

/** The positions and the sizes of the parts of one face. */
export interface FacePlan {
  /** The center of the right eyeball. */
  eye: { x: number; y: number; z: number; radius: number };
  /** Half of the width of the eye opening, and its height above and below the corners. */
  opening: { half: number; up: number; down: number; tilt: number };
  mouth: { y: number; half: number; smile: number };
  /** The center of the right nostril. */
  nostril: { x: number; y: number };
  /** The height of the inner end of an eyebrow. */
  brow: number;
}

/** The flat planes of the face, as in a sculpture: a direction from the center of the head, and the depth of the cut. */
const FLATS: [number, number, number, number][] = [
  [0.6, -0.47, -0.6, 0.034], [0.42, -0.2, -0.85, 0.014], [0.68, 0.2, -0.6, 0.02], [0.55, -0.72, -0.25, 0.022], [0.16, -0.95, -0.72, 0.012],
];

export const EYE_Y = -0.03;
export const EYE_Z = -0.635;
/** The width of an eyeball relative to its height. */
export const EYE_WIDTH = 1.1;

export function facePlan({ youth, female, traits = AVERAGE }: FaceShape): FacePlan {
  const open = lerp(1, 1.3, youth) * (female ? 1.08 : 1) * (1 + traits.eyeOpen * 0.12);
  return {
    eye: { x: lerp(0.282, 0.3, youth) + traits.eyeSpace * 0.014, y: EYE_Y, z: EYE_Z, radius: lerp(0.16, 0.18, youth) },
    opening: { half: lerp(0.158, 0.17, youth), up: 0.068 * open, down: 0.04 * open, tilt: 0.018 + (female ? 0.012 : 0) + traits.eyeTilt * 0.008 },
    mouth: { y: lerp(-0.565, -0.53, youth), half: lerp(female ? 0.215 : 0.23, 0.19, youth) + traits.mouth * 0.018, smile: 0.03 },
    nostril: { x: 0.052 * lerp(female ? 0.92 : 1, 0.92, youth) * (1 + traits.noseWidth * 0.14), y: lerp(-0.275, -0.235, youth) - traits.noseLength * 0.022 - 0.07 },
    brow: lerp(female ? 0.165 : 0.135, 0.18, youth) + traits.brow * 0.018,
  };
}

/** The distance inside the eye opening. It is positive where the eyeball is visible. `x` is positive. */
export function eyeOpening({ eye, opening }: FacePlan, x: number, y: number): number {
  const u = (x - eye.x) / opening.half;
  if (Math.abs(u) >= 1) return -0.02 - (Math.abs(u) - 1) * opening.half;
  const [upper, lower] = eyeEdges({ eye, opening }, u);
  return Math.min(upper - y, y - lower);
}

/** The heights of the upper and the lower edge of the eye opening. `u` is from -1 at the nose to 1 at the temple. */
export function eyeEdges({ eye, opening }: Pick<FacePlan, 'eye' | 'opening'>, u: number): [number, number] {
  const line = eye.y + opening.tilt * u;
  const arc = Math.max(0, 1 - u * u);
  return [line + opening.up * arc ** 0.62 * (1 - 0.14 * u), line - opening.down * arc ** 0.75 * (1 + 0.2 * u)];
}

/** The surface of the head without the ears. */
export function headShape(face: FaceShape): Sdf {
  const { youth, female, traits: t = AVERAGE } = face;
  const plan = facePlan(face);
  const { eye, opening, mouth } = plan;
  const strong = female ? 0 : 1 - youth;
  const adult = 1 - youth;
  const chinY = lerp(female ? -0.85 : -0.88, -0.75, youth) - t.chin * 0.025;
  const chinZ = lerp(-0.71, -0.62, youth) - strong * 0.015;
  const angleX = lerp(female ? 0.385 : 0.455, 0.37, youth) + t.jaw * 0.03;

  const cranium = ellipsoid(0, 0.24, 0.1, lerp(0.69, 0.75, youth), lerp(0.77, 0.8, youth), 0.92);
  const forehead = ellipsoid(0, 0.3, -0.36, 0.49, 0.4, lerp(0.47, 0.5, youth));
  const mask = ellipsoid(0, -0.2, -0.24, lerp(female ? 0.54 : 0.555, 0.6, youth) + t.width * 0.025, lerp(0.64, 0.6, youth), 0.58);
  const jaw = rod([angleX, lerp(-0.5, -0.42, youth), 0.0], [0.115 + strong * 0.03, chinY + 0.02, chinZ + 0.02], 0.13, 0.095);
  const chin = ellipsoid(0, chinY, chinZ, lerp(female ? 0.13 : 0.165, 0.12, youth), 0.115, 0.14);
  const cheekbone = ellipsoid(0.41, -0.14, -0.47, 0.17, 0.1, 0.2);
  const cheekSize = lerp(female ? 0.17 : 0.145, 0.235, youth) + t.cheek * 0.02;
  const cheek = ellipsoid(0.33, lerp(-0.34, -0.38, youth), -0.52, cheekSize, cheekSize * 1.05, lerp(0.225, 0.27, youth));
  const browBone = rod([0.1, 0.15, -0.77], [0.4, 0.17, -0.62], lerp(0.075, 0.1, strong), 0.08);
  const socket = ellipsoid(eye.x - 0.02, eye.y + 0.015, -0.94, 0.215, 0.125, 0.18);
  const lid = ellipsoid(eye.x, eye.y, eye.z, eye.radius * 1.07 * EYE_WIDTH, eye.radius * 1.07, eye.radius * 1.07);

  const tipY = lerp(-0.275, -0.235, youth) - t.noseLength * 0.022;
  const tipZ = lerp(female ? -0.995 : -1.01, -0.9, youth) - t.noseTip * 0.025;
  const wide = lerp(female ? 0.92 : 1, 0.92, youth) * (1 + t.noseWidth * 0.14);
  const bridge = rod([0, lerp(0.1, 0.02, youth), lerp(-0.775, -0.74, youth)], [0, tipY + 0.035, tipZ + 0.07], 0.044 * wide, 0.054 * wide);
  const tip = ellipsoid(0, tipY + 0.002, tipZ + 0.008, 0.062 * wide, 0.055, 0.066);
  const base = ellipsoid(0, tipY - 0.012, tipZ + 0.13, 0.094 * wide, 0.058, 0.13);
  const ala = rod([0.058 * wide, tipY - 0.014, tipZ + 0.075], [0.09 * wide, tipY - 0.024, tipZ + 0.155], 0.033, 0.04);
  const nostril = ellipsoid(0.052 * wide, tipY - 0.082, tipZ + 0.095, 0.024, 0.028, 0.042);

  const muzzle = ellipsoid(0, mouth.y + 0.03, -0.63, 0.28, 0.23, lerp(0.235, 0.22, youth));
  const full = lerp(female ? 1.15 : 0.92, 1.05, youth) * (1 + t.lips * 0.2);
  const m = mouth.y;
  const lipZ = lerp(-0.865, -0.84, youth);
  const upperLip = rod([0.035, m + 0.032 * full, lipZ], [mouth.half * 0.9, m + 0.012, lipZ + 0.115], 0.034 * full, 0.012);
  const lowerLip = rod([0.02, m - 0.042 * full, lipZ + 0.012], [mouth.half * 0.78, m - 0.012, lipZ + 0.1], 0.043 * full, 0.016);
  const underLip = ellipsoid(0, m - 0.145, -0.94, 0.13, 0.035, 0.07);
  const fold = (value: number, size: number) => Math.exp(-((value / size) ** 2));

  const mass: Sdf = (px, y, z) => {
    const x = Math.abs(px);
    let d = join(cranium(px, y, z), forehead(px, y, z), 0.2);
    d = join(d, mask(px, y, z), 0.3);
    d = join(d, jaw(x, y, z), 0.16);
    if (z > 0.35) return d;
    d = join(d, chin(px, y, z), 0.12);
    d = join(d, cheekbone(x, y, z), 0.18);
    return join(d, cheek(x, y, z), 0.2);
  };
  const flats = FLATS.map(([dx, dy, dz, depth]) => {
    const p = surfacePoint(mass, new Vector3(), new Vector3(dx, dy, dz).normalize(), new Vector3());
    const n = gradient(mass, p, new Vector3());
    return { n, height: n.dot(p) - depth * lerp(1, 0.3, youth) * (female ? 0.75 : 1) };
  });

  return (px, y, z) => {
    const x = Math.abs(px);
    let d = mass(px, y, z);
    if (z > 0.35) return d;
    const middle = 0.08 * smoothstep(0.24, 0.04, x);
    for (const { n, height } of flats) d = carve(d, height + middle - n.x * x - n.y * y - n.z * z, 0.035);
    d = join(d, browBone(x, y, z), 0.13);
    d = carve(d, socket(x, y, z), 0.13);
    d = join(d, muzzle(px, y, z), 0.15);
    d = join(d, lid(x, y, z), 0.045);
    d = join(d, bridge(px, y, z), 0.085);
    d = join(d, base(px, y, z), 0.07);
    d = join(d, tip(px, y, z), 0.08);
    d = join(d, ala(x, y, z), 0.05);
    d = carve(d, nostril(x, y, z), 0.025);
    d = join(d, upperLip(x, y, z), 0.028);
    d = join(d, lowerLip(x, y, z), 0.03);
    d = carve(d, underLip(px, y, z), 0.08);
    if (z > -0.5) return d;

    const u = (x - eye.x) / opening.half;
    if (Math.abs(u) < 1.25 && y > eye.y) {
      const [upper] = eyeEdges(plan, Math.max(-1, Math.min(1, u * 0.9)));
      d += 0.009 * fold(y - upper - 0.034, 0.021) * smoothstep(1.25, 0.7, Math.abs(u));
    }
    if (x < mouth.half * 1.1 && Math.abs(y - m) < 0.08) {
      d += 0.02 * fold(y - m - mouth.smile * (x / mouth.half) ** 2, 0.012) * smoothstep(1.1, 0.85, x / mouth.half);
    }
    const nasolabial = x - lerp(0.17, 0.3, (-0.3 - y) / 0.28);
    if (y < -0.26 && y > -0.64) d += 0.005 * adult * fold(nasolabial, 0.04) * smoothstep(-0.26, -0.34, y) * smoothstep(-0.64, -0.52, y);
    return d;
  };
}

/** The surface of the right ear. X points away from the head, and the front is at -Z. */
export const earShape: Sdf = (() => {
  const body = ellipsoid(0, 0, 0, 0.045, 0.19, 0.115);
  const lobe = ellipsoid(0.008, -0.165, -0.035, 0.034, 0.06, 0.052);
  const bowl = ellipsoid(0.075, -0.03, -0.012, 0.062, 0.1, 0.058);
  const inner = rod([0.035, 0.1, 0.02], [0.03, -0.09, 0.048], 0.016);
  return (x, y, z) => {
    const rim = Math.sqrt(((Math.sqrt((y / 0.17) ** 2 + (z / 0.1) ** 2) - 1) * 0.12) ** 2 + (x - 0.032) ** 2) - 0.022;
    const open = smoothstep(-0.13, -0.04, y) * 0.04;
    let d = join(body(x, y, z), lobe(x, y, z), 0.05);
    d = join(d, rim + 0.04 - open, 0.03);
    d = join(d, inner(x, y, z), 0.02);
    return carve(d, bowl(x, y, z), 0.025);
  };
})();
