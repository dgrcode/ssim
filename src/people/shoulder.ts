import { BufferAttribute, BufferGeometry, Color, Mesh, Quaternion, Sphere, Vector3, type Material } from 'three';
import { shoulderHeight, type Dims } from './dims';
import { SUIT, SUIT_SHADE, UNDER } from './palette';
import { lerp, smoothstep } from './sculpt';

/** The upper end of the sleeve on the arm: its distance below the shoulder joint, and its half width and half depth. */
export function sleeveTop(d: Dims) {
  const r = d.limb;
  return { drop: r * 1.3 * Math.min(1, d.upperArm / (r * 4)), rx: r * 1.03, rz: r * 1.07 };
}

const AROUND = 32;
/** The number of rows on the blue part and on the white part. */
const BLUE_ROWS = 11;
const WHITE_ROWS = 15;
const ROWS = BLUE_ROWS + WHITE_ROWS;
/** The number of points around the cord between the two parts. */
const CORD = 6;
const WRINKLES = 3;

/**
 * The cloth between the trunk and one arm, in the frame of the chest bone.
 * One end stays on the trunk and the other end follows the arm. The cloth stretches on one side and contracts with wrinkles on the other side.
 */
export class ShoulderCloth {
  readonly mesh: Mesh;
  private readonly joint: Vector3;
  private readonly last = new Quaternion(0, 0, 0, 0);
  /** For each line from the trunk to the arm: its two ends at rest, and its length at rest. */
  private readonly lines: { trunk: Vector3; arm: Vector3; upper: number; hem: number; length: number }[];

  constructor(private readonly d: Dims, private readonly side: -1 | 1, material: Material) {
    const r = d.limb;
    const { drop, rx, rz } = sleeveTop(d);
    const low = drop / (r * 1.3);
    this.joint = new Vector3(side * d.shoulder, shoulderHeight(d), 0);
    this.lines = Array.from({ length: AROUND }, (_, j) => {
      const angle = (j / AROUND) * Math.PI * 2;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const upper = (1 + cos) / 2;
      const trunk = new Vector3(side * r * (-1.5 - 0.4 * cos), r * (cos > 0 ? -0.72 + 1.45 * cos : (-0.72 + 1.45 * cos) * low), sin * r * 1.1);
      const arm = new Vector3(side * rx * cos, -drop, sin * rz);
      return { trunk, arm, upper, hem: lerp(0.86, 0.5, smoothstep(0, 1, upper)), length: trunk.distanceTo(arm) };
    });

    const count = (ROWS + CORD) * AROUND;
    const geometry = new BufferGeometry();
    const colors = new Float32Array(count * 3);
    const rough = new Float32Array(count);
    const tints = [UNDER, SUIT, SUIT_SHADE].map((hex) => new Color(hex));
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / AROUND);
      const part = row < BLUE_ROWS ? 0 : row < ROWS ? 1 : 2;
      tints[part]!.toArray(colors, i * 3);
      rough[i] = part === 2 ? 0.5 : 0.82;
    }
    const index: number[] = [];
    const quad = (a: number, b: number, c: number, e: number) => (side > 0 ? index.push(a, c, b, b, c, e) : index.push(a, b, c, b, e, c));
    for (let row = 0; row < ROWS - 1; row++) {
      if (row === BLUE_ROWS - 1) continue;
      for (let j = 0; j < AROUND; j++) {
        const next = (j + 1) % AROUND;
        quad(row * AROUND + next, row * AROUND + j, (row + 1) * AROUND + next, (row + 1) * AROUND + j);
      }
    }
    for (let k = 0; k < CORD; k++) {
      for (let j = 0; j < AROUND; j++) {
        const next = (j + 1) % AROUND;
        const [a, b] = [ROWS + k, ROWS + ((k + 1) % CORD)];
        quad(a * AROUND + next, a * AROUND + j, b * AROUND + next, b * AROUND + j);
      }
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.setAttribute('aRough', new BufferAttribute(rough, 1));
    geometry.setIndex(index);
    geometry.boundingSphere = new Sphere(this.joint.clone(), r * 5);
    this.mesh = new Mesh(geometry, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.update(new Quaternion());
  }

  /** Fits the cloth to the rotation of the arm. */
  update(rotation: Quaternion): void {
    if (this.last.equals(rotation)) return;
    this.last.copy(rotation);
    const { joint, side, lines, d: { limb: r } } = this;
    const position = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    const normal = this.mesh.geometry.getAttribute('normal') as BufferAttribute;
    const p = position.array;
    const n = normal.array;
    const down = new Vector3(0, -1, 0).applyQuaternion(rotation);
    const [end, chord, start, point, across, along, out] = Array.from({ length: 7 }, () => new Vector3()) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
    const wrinkles: number[] = [];

    lines.forEach(({ trunk, arm, upper, hem, length }, j) => {
      end.copy(arm).applyQuaternion(rotation);
      chord.subVectors(end, trunk);
      const distance = chord.length();
      const pull = lerp(0.7, 1.5, upper) * distance;
      start.set(side, -0.1, 0).normalize().lerp(chord.divideScalar(distance), 0.45 * (1 - upper)).normalize().multiplyScalar(pull);
      wrinkles.push(r * 0.22 * smoothstep(0.02, 0.5, 1 - distance / length));
      for (let row = 0; row < ROWS; row++) {
        const t = row < BLUE_ROWS ? (row / (BLUE_ROWS - 1)) * hem : hem + ((row - BLUE_ROWS) / (WHITE_ROWS - 1)) * (1 - hem);
        const t2 = t * t;
        const t3 = t2 * t;
        point.copy(trunk).multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(start, t3 - 2 * t2 + t).addScaledVector(end, 3 * t2 - 2 * t3).addScaledVector(down, (t3 - t2) * pull).add(joint);
        point.toArray(p, (row * AROUND + j) * 3);
      }
    });

    const read = (array: ArrayLike<number>, row: number, j: number, target: Vector3) => target.fromArray(array as number[], (row * AROUND + ((j + AROUND) % AROUND)) * 3);
    const shade = () => {
      for (let row = 0; row < ROWS; row++) {
        const before = row === 0 || row === BLUE_ROWS ? row : row - 1;
        const after = row === BLUE_ROWS - 1 || row === ROWS - 1 ? row : row + 1;
        for (let j = 0; j < AROUND; j++) {
          read(p, row, j + 1, across).sub(read(p, row, j - 1, point));
          read(p, after, j, along).sub(read(p, before, j, point));
          out.crossVectors(across, along).multiplyScalar(side);
          if (row === ROWS - 1) out.copy(lines[j]!.arm).setY(0).applyQuaternion(rotation);
          out.normalize().toArray(n, (row * AROUND + j) * 3);
        }
      }
    };
    shade();
    if (wrinkles.some((depth) => depth > 0)) {
      for (let row = 0; row < ROWS; row++) {
        for (let j = 0; j < AROUND; j++) {
          const { hem } = lines[j]!;
          const t = row < BLUE_ROWS ? (row / (BLUE_ROWS - 1)) * hem : hem + ((row - BLUE_ROWS) / (WHITE_ROWS - 1)) * (1 - hem);
          const depth = wrinkles[j]! * Math.sin(t * Math.PI) * Math.sin(t * Math.PI * 2 * WRINKLES);
          read(p, row, j, point).addScaledVector(read(n, row, j, out), depth).toArray(p, (row * AROUND + j) * 3);
        }
      }
      shade();
    }

    for (let j = 0; j < AROUND; j++) {
      read(n, BLUE_ROWS, j, out);
      read(p, BLUE_ROWS + 1, j, along).sub(read(p, BLUE_ROWS - 2, j, point)).normalize();
      for (let k = 0; k < CORD; k++) {
        const angle = (k / CORD) * Math.PI * 2;
        const at = ((ROWS + k) * AROUND + j) * 3;
        across.copy(out).multiplyScalar(Math.cos(angle)).addScaledVector(along, Math.sin(angle)).toArray(n, at);
        read(p, BLUE_ROWS, j, point).addScaledVector(across, r * 0.05).toArray(p, at);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}
