import { CircleGeometry, Color, CylinderGeometry, Vector3, type BufferGeometry } from 'three';
import { ball, box, PartList, ring } from './geometry';
import { SUIT, SUIT_SHADE, UNDER, UNDER_DARK } from './palette';
import { cord, curve, lerp, loft, smoothstep } from './sculpt';

// All lengths below are in units of the head radius, relative to the center of the head.

/** Half of the width and of the depth of the shell. */
const HALF = { x: 1.14, z: 1.48 };
/** The height of the widest part of the shell. */
const MIDDLE = 0.12;
/** The half axis and the exponent of the upper and the lower part. A larger exponent makes straighter walls. */
const UPPER = { axis: 1.5, power: 2.2 };
const LOWER = { axis: 1.9, power: 3 };
/** The lower edge of the shell. It rises toward the back. */
const rimHeight = (z: number) => -0.86 + 0.2 * z;
/** The angle in rad that the visor points down. */
const TILT = 0.15;
const SEGMENTS = 80;

/** The geometry of one helmet. The origin is the center of the head, and the face points to -Z. */
export interface HelmetShape {
  /** The shell, the rings, the cloth at the neck, and the lamp housings, with a color for each vertex. */
  hard: BufferGeometry;
  glass: BufferGeometry;
  /** The glass of the two lamps. */
  lenses: BufferGeometry[];
}

/** The distance from the middle of the shell, where 1 is on the shell. `y` is relative to the middle. */
function reach(x: number, y: number, z: number): number {
  const { axis, power } = y > 0 ? UPPER : LOWER;
  return (Math.hypot(x / HALF.x, z / HALF.z) ** power + Math.abs(y / axis) ** power) ** (1 / power);
}

/** Tells if a point has space in the helmet. */
export const fitsInHelmet = (x: number, y: number, z: number) => y >= rimHeight(z) && reach(x, y - MIDDLE, z) < 0.97;

/** The point of the shell in a direction from its middle. */
function shell(direction: Vector3): Vector3 {
  const p = direction.clone().divideScalar(reach(direction.x, direction.y, direction.z));
  p.y += MIDDLE;
  return p;
}

/** The point of the lower edge at the angle `a` around the vertical axis. */
function rimPoint(a: number, above: number): Vector3 {
  const p = new Vector3();
  let share = 0.9;
  for (let i = 0; i < 12; i++) {
    p.set(Math.cos(a) * HALF.x * share, 0, Math.sin(a) * HALF.z * share);
    p.y = rimHeight(p.z) + above;
    share = (1 - Math.abs((p.y - MIDDLE) / LOWER.axis) ** LOWER.power) ** (1 / LOWER.power);
  }
  return p;
}

/** The angle between the axis of the visor and the edge of the glass. `turn` goes around the axis. */
function visorEdge(turn: number): number {
  const [x, y] = [Math.cos(turn), Math.sin(turn)];
  const n = y > 0 ? 3 : 2.3;
  return ((Math.abs(x) / 1.16) ** n + (Math.abs(y) / (y > 0 ? 0.56 : 0.5)) ** n) ** (-1 / n);
}

/** `r` is the radius of the head. */
export function helmetShape(r: number): HelmetShape {
  const point = (turn: number, angle: number, size: number) => {
    const [x, y, z] = [Math.sin(angle) * Math.cos(turn), Math.sin(angle) * Math.sin(turn), -Math.cos(angle)];
    const p = shell(new Vector3(x, y * Math.cos(TILT) + z * Math.sin(TILT), z * Math.cos(TILT) - y * Math.sin(TILT)));
    p.multiplyScalar(1 + (size - 1) * smoothstep(0.02, 0.2, p.y - rimHeight(p.z)));
    p.y = Math.max(p.y, rimHeight(p.z));
    return p.multiplyScalar(r);
  };
  const angles = Array.from({ length: SEGMENTS }, (_, j) => (j / SEGMENTS) * Math.PI * 2);
  const parts = new PartList();
  const white = new Color(SUIT);
  const under = new Color(UNDER_DARK);

  /** The width of the raised band around the visor. It is widest on the forehead. */
  const band = (turn: number) => 0.09 + 0.15 * Math.max(0, Math.sin(turn));
  const steps = [0, 0.15, 0.5, 0.86, 0.93, 1, 1.07, 1.3];
  const rest = 28;
  const rows = [
    ...steps.map((s) => angles.map((turn) => point(turn, visorEdge(turn) + band(turn) * s, 1 + 0.045 * smoothstep(1.02, 0.9, s)))),
    ...Array.from({ length: rest }, (_, i) => angles.map((turn) => {
      const start = visorEdge(turn) + band(turn) * 1.3;
      return point(turn, start + ((Math.PI - start) * (i + 1)) / rest, 1);
    })),
  ];
  parts.add(0, loft(rows), (p) => (p.y < rimHeight(p.z / r) * r + 1e-5 ? under : white), { rough: 0.4 });
  const outward = (p: Vector3) => p.clone().normalize();
  parts.add(0, cord(angles.map((turn) => point(turn, visorEdge(turn), 1.02)), r * 0.04, outward), SUIT_SHADE, { rough: 0.35 });
  const flat = (p: Vector3) => new Vector3(p.x, 0, p.z).normalize();
  for (const [above, size, tint] of [[0, 0.085, SUIT_SHADE], [0.12, 0.045, SUIT]] as const) {
    parts.add(0, cord(angles.map((a) => rimPoint(a, above).multiply(new Vector3(r * (1 + above * 0.3), r, r * (1 + above * 0.3)))), r * size, flat), tint, { rough: 0.3 });
  }

  const neck = Array.from({ length: 22 }, (_, i) => i / 21).map((t) => angles.map((a) => {
    const z = Math.sin(a);
    const top = rimHeight(z) + 0.06;
    const radius = curve([[0, 0.92], [0.5, 0.95], [1, 1.02]], t) + 0.018 * Math.sin(t * 19 + Math.sin(a * 2 + 1) * 1.4) * Math.sin(t * Math.PI);
    return new Vector3(Math.cos(a) * radius * lerp(0.95, 1, t), top + (-1.3 - top) * t, z * radius).multiplyScalar(r);
  }));
  parts.add(0, loft(neck), UNDER, { rough: 0.85 });

  const lenses: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    /** Puts a part, made around the X axis, on the side of the shell. */
    const onEar = (geometry: BufferGeometry, out: number) => geometry.translate(s * r * out, 0, 0).rotateY(s * -0.16).translate(0, r * 0.1, r * 0.22);
    parts.add(0, onEar(new CylinderGeometry(r * 0.5, r * 0.57, r * 0.28, 40).rotateZ(-s * Math.PI / 2), HALF.x - 0.13), SUIT, { rough: 0.4 });
    parts.add(0, onEar(ring(r * 0.47, r * 0.055, Math.PI * 2, 40).rotateY(Math.PI / 2), HALF.x + 0.01), SUIT_SHADE, { rough: 0.35 });
    parts.add(0, onEar(ball(r * 0.37, 28).scale(0.2, 1, 1), HALF.x), UNDER, { rough: 0.4 });
    const lamp = shell(new Vector3(s, -0.42, -0.42)).multiplyScalar(r);
    parts.add(0, box(r * 0.14, r * 0.2, r * 0.24, r * 0.05), SUIT_SHADE, { at: [lamp.x + s * r * 0.05, lamp.y, lamp.z], rough: 0.4 });
    lenses.push(new CircleGeometry(r * 0.055, 16).rotateY(Math.PI).translate(lamp.x + s * r * 0.05, lamp.y, lamp.z - r * 0.125));
  }

  const glass = loft(Array.from({ length: 15 }, (_, i) => angles.map((turn) => {
    const k = Math.max(1e-3, i / 14);
    return point(turn, visorEdge(turn) * k, 0.995 + 0.03 * (1 - k * k));
  })));
  return { hard: parts.build(), glass, lenses };
}
