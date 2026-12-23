import { BufferGeometry, Color, SphereGeometry, Vector3 } from 'three';
import { ball, capsule, dome, ring, tube, type PartList, type V3 } from './geometry';
import { seeded } from './look';
import type { Look, HairStyle } from './look';

/** Height of the eyes above the head bone, as a fraction of the head radius. */
export const EYE_HEIGHT = 0.92;
export const EYE_DEPTH = 0.74;

/** The upper eyelid rests at this backward angle from its closed geometry. */
const LID_OPEN = 0.55;

/** The center of the head above the head bone, as a fraction of the head radius. */
export const HEAD_CENTER = 0.98;

function skull(r: number): BufferGeometry {
  const g = new SphereGeometry(1, 30, 22);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const low = Math.max(0, -v.y - 0.1);
    v.x *= 0.93 * (1 - 0.26 * low * low);
    v.z *= v.z < 0 ? 0.93 - 0.06 * low * low : 0.98 - 0.18 * low;
    p.setXYZ(i, v.x * r, v.y * r * 1.07, v.z * r);
  }
  g.computeVertexNormals();
  return g;
}

const wrap = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
const blend = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/** The hairline as an angle from the top of the head: `front` at the face, then `side`, then `back`. */
const hairline = (front: number, side: number, back: number) => (a: number) => {
  const w = wrap(a);
  return w < Math.PI / 2 ? blend(front, side, (w - 0.45) / 0.45) : blend(side, back, (w - Math.PI / 2) / 0.9);
};

function hair(parts: PartList, bone: number, r: number, style: HairStyle, tint: number, seed: number) {
  const cy = r * HEAD_CENTER;
  const rough = 0.6;
  const random = seeded(seed);
  const shell = (scale: number, limit: (a: number) => number, at: V3 = [0, 0, 0]) =>
    parts.add(bone, dome(r * scale, limit, 30, 10), tint, { at: [at[0], cy + at[1], at[2]], scale: [0.96, 1.08, 1], rough });
  const lump = (x: number, y: number, z: number, s: number, scale: V3 = [1, 1, 1], detail = 12) =>
    parts.add(bone, ball(r * s, detail), tint, { at: [x * r, cy + y * r, z * r], scale, rough });

  const swept = (line: (a: number) => number, amount: number) => (a: number) => line(a) + (wrap(a) < 1.1 ? Math.sin(a * 1.4 + 0.3) * amount * (1 - wrap(a) / 1.1) : 0);
  if (style === 'short') {
    shell(1.06, swept(hairline(1.14, 1.62, 2.2), 0.05));
    lump(0.05, 0.86, -0.42, 0.42, [1.5, 0.6, 1.1]);
  } else if (style === 'swoop') {
    shell(1.07, swept(hairline(1.12, 1.66, 2.25), 0.16));
    lump(-0.14, 0.86, -0.4, 0.5, [1.35, 0.65, 1.1]);
  } else if (style === 'bob' || style === 'long') {
    shell(1.1, swept(hairline(1.14, 2.2, 2.45), 0.16));
    for (const s of [-1, 1]) parts.add(bone, capsule(r * 0.24, r * 0.6), tint, { at: [s * r * 0.86, cy - r * 0.42, r * 0.1], scale: [0.7, 1, 1.25], rough });
    if (style === 'long') parts.add(bone, capsule(r * 0.66, r * 0.85), tint, { at: [0, cy - r * 0.72, r * 0.52], scale: [1.25, 1, 0.55], rough });
  } else if (style === 'ponytail' || style === 'bun') {
    shell(1.08, swept(hairline(1.12, 1.72, 2.3), 0.12));
    if (style === 'bun') lump(0, 0.95, 0.52, 0.46);
    else {
      lump(0, 0.35, 1.02, 0.3);
      parts.add(bone, capsule(r * 0.27, r * 0.8), tint, { at: [0, cy - r * 0.25, r * 1.18], turn: [-0.3, 0, 0], rough });
    }
    parts.add(bone, ring(r * 0.2, r * 0.07), 0xf2b33d, style === 'bun' ? { at: [0, cy + r * 0.72, r * 0.42], turn: [-0.9, 0, 0] } : { at: [0, cy + r * 0.3, r * 1.04], turn: [-1.2, 0, 0] });
  } else if (style === 'curls' || style === 'afro') {
    const big = style === 'afro';
    const line = hairline(big ? 1 : 1.08, 1.68, 2.25);
    shell(big ? 1.16 : 1.05, line);
    const count = big ? 110 : 85;
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2 - Math.PI;
      const angle = Math.acos(1 - random() * (1 - Math.cos(line(a))));
      const d = big ? 1.14 : 1.03;
      lump(Math.sin(angle) * Math.sin(a) * d * 0.96, Math.cos(angle) * d * 1.08, -Math.sin(angle) * Math.cos(a) * d, (big ? 0.22 : 0.18) + random() * 0.05, [1, 1, 1], 7);
    }
  } else {
    shell(1.012, hairline(0.85, 1.3, 1.9));
    for (let i = 0; i < 3; i++) lump(-0.08 + i * 0.09, 1.12, -0.32 - i * 0.04, 0.12, [0.8, 1.3, 0.8]);
  }
}

/**
 * Adds the head with its face to `parts`. The origin of the head bone is at the bottom of the head.
 * `lids` is a bone at the height of the eyes; a negative X rotation of it closes the eyes.
 */
export function buildHead(parts: PartList, bone: number, lids: number, r: number, look: Look, young: boolean, seed: number) {
  const cy = r * HEAD_CENTER;
  const skin = new Color(look.skin);
  const blush = skin.clone().lerp(new Color(0xd0524a), 0.3);
  const shade = new Vector3();
  const tint = new Color();
  parts.add(bone, skull(r), (p) => {
    shade.set(Math.abs(p.x) / r - 0.48, p.y / r - cy / r + 0.3, p.z / r + 0.78);
    return tint.copy(skin).lerp(blush, Math.max(0, 1 - shade.length() / 0.34));
  }, { at: [0, cy, 0], rough: 0.62 });

  const ey = r * EYE_HEIGHT;
  const eyeScale = young ? 1.12 : 1;
  const dark = skin.clone().multiplyScalar(0.55).getHex();
  for (const s of [-1, 1]) {
    const x = s * r * 0.34;
    const er = r * 0.17 * eyeScale;
    parts.add(bone, ball(er, 18), 0xf7f4ee, { at: [x, ey, -r * EYE_DEPTH], scale: [1.08, 1, 1], rough: 0.25 });
    const front = -r * EYE_DEPTH - er;
    parts.add(bone, ball(er * 0.63, 16), look.iris, { at: [x, ey, front + er * 0.13], scale: [1, 1, 0.3], rough: 0.2 });
    parts.add(bone, ball(er * 0.33, 12), 0x0d0a09, { at: [x, ey, front + er * 0.01], scale: [1, 1, 0.3], rough: 0.2 });
    parts.add(bone, ball(er * 0.13, 8), 0xffffff, { at: [x + er * 0.2, ey + er * 0.22, front - er * 0.11], rough: 0.1 });

    const lid = dome(er * 1.13, () => 1.08, 24, 8).rotateX(LID_OPEN);
    parts.add(lids, lid, look.skin, { at: [x, 0, 0], scale: [1.09, 1, 1], rough: 0.62 });
    const lash = ring(er, er * 0.065, Math.PI * 0.86).rotateZ(Math.PI * 0.07).rotateX(-Math.PI / 2).translate(0, er * 0.53, 0).rotateX(LID_OPEN);
    parts.add(lids, lash, dark, { at: [x, 0, 0], scale: [1.09, 1, 1] });

    parts.add(bone, capsule(r * 0.028, r * 0.24), new Color(look.hair).multiplyScalar(0.8).getHex(), {
      at: [x * 1.02, ey + r * 0.285, -r * 0.9], turn: [0, s * -0.3, Math.PI / 2 - s * 0.1],
    });
    parts.add(bone, ball(r * 0.19, 12), look.skin, { at: [s * r * 0.92, cy - r * 0.08, r * 0.04], scale: [0.45, 1, 0.75], rough: 0.62 });
    parts.add(bone, ball(r * 0.085, 8), dark, { at: [s * r * 0.975, cy - r * 0.08, r * 0.015], scale: [0.3, 1, 0.7] });
  }

  const nose = new Color(look.skin).lerp(new Color(0xc0604a), 0.1).getHex();
  parts.add(bone, ball(r * (young ? 0.1 : 0.125), 14), nose, { at: [0, cy - r * 0.24, -r * 0.93], scale: [1, 0.85, 0.85], rough: 0.55 });
  if (!young) parts.add(bone, capsule(r * 0.06, r * 0.2), look.skin, { at: [0, cy - r * 0.1, -r * 0.9], turn: [0.28, 0, 0], rough: 0.62 });
  const lip = new Color(look.skin).lerp(new Color(0x8e2f35), 0.62).getHex();
  parts.add(bone, ring(r * 0.24, r * 0.033, Math.PI * 0.62), lip, {
    at: [0, cy - r * 0.29, -r * 0.875], turn: [0.3, 0, Math.PI * 1.19], rough: 0.4,
  });
  parts.add(bone, tube(r * 0.36, r * 0.4, r * 0.7), look.skin, { at: [0, r * 0.12, r * 0.05], rough: 0.62 });

  hair(parts, bone, r, look.style, look.hair, seed);
}
