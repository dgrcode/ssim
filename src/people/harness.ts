import { Color, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Dims } from './dims';
import { ball, box, ring, type PartList } from './geometry';
import { BONE_INDEX, SUIT, SUIT_SHADE, UNDER } from './palette';
import { clip, cord, loft, smoothstep, strand } from './sculpt';
import type { Torso } from './torso';

const METAL = 0xa7afb9;
const DEVICE = 0x27458c;
const SCREEN = 0x0f1d44;
const SEGMENTS = 80;

type Weights = (p: Vector3) => [number, number, number];

/**
 * Adds the hard yoke on the chest and the back, its cords, and its instruments.
 * `at` is the rest position of the chest bone. `weights` must be the weights of the torso.
 */
export function buildHarness(parts: PartList, d: Dims, torso: Torso, at: Vector3, accent: number, weights: Weights) {
  const { torsoWidth: w, chest: c, limb: r } = d;
  const thick = w * 0.06;
  const low = (a: number) => c * ((Math.sin(a) < 0 ? 0.3 : 0.2) - (Math.sin(a) < 0 ? 0.29 : 0.17) * smoothstep(0.15, 0.85, Math.abs(Math.cos(a))));
  const high = (a: number) => c * (0.98 - 0.12 * Math.max(0, -Math.sin(a)) ** 2);
  const hole = { y: c * 0.54, height: c * 0.36, width: 0.72 };
  /** The distance to the edge of the plate. It is positive on the plate. */
  const inside = (a: number, y: number) => {
    const e = Math.hypot(Math.sin(a) / hole.width, (y - hole.y) / hole.height);
    return Math.min(y - low(a), high(a) - y, (e - 1) * c * 0.3);
  };
  const hump = (a: number, y: number) => w * 0.05 * Math.max(0, Math.sin(a)) ** 2 * Math.exp(-(((y - c * 0.9) / (c * 0.1)) ** 2));
  const move = (p: Vector3) => p.add(at);
  const white = new Color(SUIT);
  const rows = Array.from({ length: 49 }, (_, i) => c * (1.04 - (1.1 * i) / 48));
  const angles = Array.from({ length: SEGMENTS }, (_, j) => (j / SEGMENTS) * Math.PI * 2);
  const plate = loft(rows.map((y) => angles.map((a) => move(torso.point(a, y, thick + hump(a, y))))));
  parts.addSkinned(clip(plate, rows.flatMap((y) => angles.map((a) => inside(a, y)))), () => white, weights, 0.5);

  const out = (p: Vector3) => new Vector3(p.x - at.x, 0, p.z - at.z).normalize();
  const loop = (point: (t: number) => [number, number]) => Array.from({ length: 72 }, (_, i) => {
    const [a, y] = point((i / 72) * Math.PI * 2);
    return move(torso.point(a, y, thick * 0.55 + hump(a, y) * 0.8));
  });
  const edge = new Color(SUIT_SHADE);
  const lines = [loop((t) => [t, low(t)]), loop((t) => [t, high(t)])];
  for (const side of [0, Math.PI]) lines.push(loop((t) => [side + Math.asin(hole.width * Math.cos(t)), hole.y + hole.height * Math.sin(t)]));
  for (const line of lines) parts.addSkinned(cord(line, w * 0.04, out), () => edge, weights, 0.45);

  /** Returns a function that adds parts at the point `x`, `y` of the front or of the back. `right`, `up`, and `depth` are offsets on that flat place. */
  const mount = (side: -1 | 1, x: number, y: number) => {
    const e = w * 0.05;
    const point = torso.face(side, x, y, thick);
    const across = torso.face(side, x + e, y, thick).sub(torso.face(side, x - e, y, thick));
    const along = torso.face(side, x, y + e, thick).sub(torso.face(side, x, y - e, thick));
    const normal = across.cross(along).normalize();
    if (normal.z * side < 0) normal.negate();
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, side), normal);
    return (geometry: BufferGeometry, tint: number, rough: number, depth: number, right = 0, up = 0) => {
      const p = move(new Vector3(right, up, side * depth).applyQuaternion(turn).add(point));
      parts.add(BONE_INDEX.chest, geometry.applyQuaternion(turn), tint, { rough, at: [p.x, p.y, p.z] });
    };
  };
  const t = w * 0.09;
  const display = mount(-1, 0, c * 0.71);
  display(box(w * 0.48, c * 0.19, t, w * 0.03), DEVICE, 0.45, 0);
  display(box(w * 0.31, c * 0.125, t * 0.3, w * 0.01), SCREEN, 0.15, t * 0.42, w * 0.05);
  for (const [i, tint] of [0x57d08a, 0xf2b33d, accent].entries()) display(ball(w * 0.022, 8), tint, 0.25, t * 0.5, -w * 0.175, c * (0.045 - i * 0.045));
  for (const s of [-1, 1]) {
    const pod = mount(-1, s * w * 0.5, c * 0.71);
    pod(box(w * 0.28, c * 0.19, t * 0.7, w * 0.07), SUIT_SHADE, 0.5, 0);
    pod(box(w * 0.2, c * 0.14, t, w * 0.04), DEVICE, 0.45, t * 0.15);
    for (const row of [-1, 0, 1]) pod(box(w * 0.13, c * 0.014, t * 0.3, w * 0.006), SUIT_SHADE, 0.75, t * 0.6, 0, c * row * 0.036);
  }
  const socket = mount(1, 0, c * 0.13);
  socket(box(w * 0.36, c * 0.1, t, w * 0.03), DEVICE, 0.45, 0);
  socket(box(w * 0.12, c * 0.04, t * 0.3, w * 0.01), accent, 0.3, t * 0.42, w * 0.07);

  const strip = Array.from({ length: 12 }, (_, i) => move(torso.face(1, 0, c * 0.1 - (d.spine * 0.95 + c * 0.1) * (i / 11), w * 0.012)));
  parts.addSkinned(strand(strip, { width: () => w * 0.1, thickness: () => w * 0.035, out: () => new Vector3(0, 0, 1), sides: 8 }), () => edge, weights, 0.6);

  parts.add(BONE_INDEX.chest, ring(d.head * 0.77, r * 0.15, Math.PI * 2, 48), METAL, { at: [at.x, at.y + c + d.neck * 0.75, at.z], turn: [Math.PI / 2, 0, 0], rough: 0.3 });
  parts.add(BONE_INDEX.chest, ring(d.head * 0.8, r * 0.14, Math.PI * 2, 48), UNDER, { at: [at.x, at.y + c + d.neck * 0.2, at.z], turn: [Math.PI / 2, 0, 0], rough: 0.85 });
}
