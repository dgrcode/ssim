import {
  BoxGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, Object3D, RepeatWrapping, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { float, texture, uv, vec2, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NO_LAMP_SHADOW } from '../core/lampShadow';
import type { Dims } from './dims';
import { litMaterial } from './materials';
import { HALF_BASE, HALF_TRACK, REAR_STEER, WHEEL_PLACES, WHEEL_RADIUS, type Quad } from './quad';

const WHEEL_WIDTH = 0.27;
/** The top of the seat and of the foot boards above the ground, and the place of the rider along the quad, in m. */
const SEAT_TOP = 0.83;
const BOARD_TOP = 0.4;
const SEAT_Z = 0.16;
/** The lean of a rider forward in rad. */
const RIDER_LEAN = 0.14;
export const LAMP = new Vector3(0, 0.74, -0.98);

type V3 = readonly [number, number, number];

function metal(r: number, g: number, b: number, roughness: number, metalness: number): MeshStandardNodeMaterial {
  const material = litMaterial(vec3(r, g, b), float(roughness));
  material.metalness = metalness;
  return material;
}

/** An open weave of wires. The empty parts are transparent. */
function weave(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  c.lineWidth = 9;
  c.strokeStyle = '#fff';
  c.beginPath();
  for (const shift of [-64, 0, 64]) {
    c.moveTo(shift, 0);
    c.lineTo(shift + 64, 64);
    c.moveTo(shift + 64, 0);
    c.lineTo(shift, 64);
  }
  c.stroke();
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

/** The materials of the vehicles that the captain uses on the ground. */
export function createMaterials() {
  const wires = metal(0.5, 0.5, 0.51, 0.45, 0.75);
  wires.opacityNode = texture(weave(), uv().mul(vec2(58, 7))).a;
  wires.alphaTest = 0.45;
  wires.side = DoubleSide;
  const lamp = litMaterial(vec3(0.9, 0.92, 1), float(0.2));
  lamp.emissiveNode = vec3(5, 5.2, 5.6);
  const screen = litMaterial(vec3(0.02, 0.03, 0.04), float(0.2));
  screen.emissiveNode = vec3(0.08, 0.28, 0.4);
  const panel = metal(0.74, 0.75, 0.76, 0.42, 0);
  panel.side = DoubleSide;
  return {
    wires, lamp, screen, panel,
    frame: metal(0.42, 0.43, 0.45, 0.38, 0.8),
    dark: metal(0.045, 0.047, 0.05, 0.7, 0),
    foil: metal(0.8, 0.52, 0.16, 0.36, 0.9),
    orange: metal(0.78, 0.2, 0.025, 0.5, 0),
    titanium: metal(0.3, 0.3, 0.31, 0.5, 0.7),
  };
}

type Materials = ReturnType<typeof createMaterials>;

/** Collects shapes, and makes one mesh for each material. */
export class Parts {
  private shapes = new Map<keyof Materials, BufferGeometry[]>();

  add(material: keyof Materials, geometry: BufferGeometry, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]): this {
    const holder = new Object3D();
    holder.position.set(...at);
    holder.rotation.set(...turn);
    holder.updateMatrix();
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    this.shapes.set(material, [...(this.shapes.get(material) ?? []), flat.applyMatrix4(holder.matrix)]);
    return this;
  }

  box(material: keyof Materials, size: V3, at: V3, turn: V3 = [0, 0, 0], round = 0.02): this {
    return this.add(material, new RoundedBoxGeometry(...size, 3, Math.min(round, ...size.map((s) => s * 0.49))), at, turn);
  }

  tube(material: keyof Materials, radius: number, ...points: V3[]): this {
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.35);
    return this.add(material, new TubeGeometry(curve, points.length > 2 ? 24 : 1, radius, 10));
  }

  build(parent: Object3D, materials: Materials): void {
    for (const [name, shapes] of this.shapes) {
      const mesh = new Mesh(mergeGeometries(shapes)!, materials[name]);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

/** A flexible wheel of woven wire with metal treads, as on the first cars on the Moon. The axle is along local X. */
function wheelParts(): Parts {
  const parts = new Parts();
  const half = WHEEL_WIDTH / 2;
  const crown = (x: number) => WHEEL_RADIUS - 0.004 - 0.026 * (x / half) ** 2;
  const profile = Array.from({ length: 9 }, (_, i) => {
    const x = -half + (i / 8) * WHEEL_WIDTH;
    return new Vector2(crown(x), x);
  });
  parts.add('wires', new LatheGeometry(profile, 56).rotateZ(Math.PI / 2));
  for (let i = 0; i < 22; i++) {
    for (const side of [-1, 1]) {
      const tread = new BoxGeometry(half * 1.05, 0.008, 0.032).rotateY(side * 0.5).translate(side * half * 0.5, WHEEL_RADIUS - 0.007, 0);
      parts.add('titanium', tread.rotateX((i / 22) * Math.PI * 2));
    }
  }
  for (const side of [-1, 1]) parts.add('frame', new TorusGeometry(crown(half), 0.011, 6, 48).rotateY(Math.PI / 2).translate(side * half, 0, 0));
  parts.add('titanium', new TorusGeometry(0.27, 0.014, 6, 40).rotateY(Math.PI / 2));
  parts.add('frame', new CylinderGeometry(0.105, 0.105, 0.17, 24).rotateZ(Math.PI / 2));
  parts.add('orange', new CylinderGeometry(0.055, 0.055, 0.19, 20).rotateZ(Math.PI / 2));
  for (let i = 0; i < 10; i++) {
    for (const side of [-1, 1]) {
      const spoke = new BoxGeometry(0.012, 0.25, 0.026).translate(0, 0.225, 0).rotateZ(-side * 0.28).translate(side * 0.045, 0, 0);
      parts.add('frame', spoke.rotateX(((i + (side > 0 ? 0.5 : 0)) / 10) * Math.PI * 2));
    }
  }
  return parts;
}

/** The dust fender of one wheel. It is on the hub, so it follows the wheel. */
function fenderParts(side: number, front: boolean): Parts {
  const parts = new Parts();
  const from = front ? -1.25 : -0.95;
  const arc = 2.2;
  const shell = (material: 'panel' | 'orange', radius: number, width: number, shift: number) =>
    parts.add(material, new CylinderGeometry(radius, radius, width, 28, 1, true, from, arc).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), [shift, 0, 0]);
  shell('panel', 0.44, WHEEL_WIDTH + 0.09, 0);
  shell('orange', 0.443, 0.035, side * (WHEEL_WIDTH / 2 + 0.02));
  const inner = -side * (WHEEL_WIDTH / 2 + 0.03);
  for (const z of [-0.2, 0.2]) parts.tube('frame', 0.01, [inner, 0, 0], [inner, 0.24, z * 0.7], [inner, 0.39, z]);
  return parts;
}

function chassisParts(): Parts {
  const parts = new Parts();
  for (const s of [-1, 1]) {
    parts.tube('frame', 0.022, [s * 0.15, 0.62, -0.92], [s * 0.2, 0.42, -0.72], [s * 0.21, 0.4, 0], [s * 0.2, 0.42, 0.72], [s * 0.16, 0.66, 0.98]);
    parts.tube('frame', 0.018, [s * 0.15, 0.62, -0.92], [s * 0.16, 0.74, -0.5], [s * 0.15, 0.7, 0], [s * 0.16, 0.7, 0.55], [s * 0.16, 0.66, 0.98]);
    for (const z of [-0.6, 0.6]) parts.tube('frame', 0.016, [s * 0.2, 0.42, z], [s * 0.16, 0.72, z * 0.85]);
    parts.box('dark', [0.2, 0.025, 0.52], [s * 0.33, BOARD_TOP - 0.012, -0.16]);
    for (let i = 0; i < 6; i++) parts.box('frame', [0.17, 0.012, 0.016], [s * 0.33, BOARD_TOP + 0.003, -0.36 + i * 0.08], [0, 0, 0], 0.004);
    parts.tube('frame', 0.014, [s * 0.2, 0.4, -0.38], [s * 0.42, 0.38, -0.36], [s * 0.42, 0.38, 0.06], [s * 0.2, 0.4, 0.08]);
    parts.box('foil', [0.02, 0.2, 0.56], [s * 0.225, 0.53, 0.04]);
    parts.add('lamp', new CylinderGeometry(0.052, 0.052, 0.02, 24).rotateX(Math.PI / 2), [s * 0.13, LAMP.y, LAMP.z]);
    parts.add('dark', new CylinderGeometry(0.066, 0.058, 0.07, 24).rotateX(-Math.PI / 2), [s * 0.13, LAMP.y, LAMP.z + 0.04]);
    parts.box('orange', [0.05, 0.03, 0.02], [s * 0.15, 0.7, 1.04], [0, 0, 0], 0.006);
    parts.tube('frame', 0.012, [s * 0.16, 0.72, 0.52], [s * 0.2, 0.8, 0.6], [s * 0.21, 0.8, 1.02]);
  }
  for (const [y, z] of [[0.42, -0.6], [0.42, 0.6], [0.66, 0.98], [0.62, -0.92]] as const) parts.tube('frame', 0.016, [-0.19, y, z], [0.19, y, z]);
  parts.box('panel', [0.43, 0.24, 0.66], [0, 0.54, 0.04], [0, 0, 0], 0.04);
  for (let i = 0; i < 7; i++) parts.box('frame', [0.3, 0.012, 0.14], [0, 0.45 + i * 0.03, 0.44], [0, 0, 0], 0.004);
  parts.box('panel', [0.4, 0.13, 0.5], [0, 0.78, -0.62], [-0.2, 0, 0], 0.055);
  parts.box('orange', [0.07, 0.012, 0.46], [0, 0.846, -0.62], [-0.2, 0, 0], 0.005);
  parts.box('dark', [0.42, 0.15, 0.08], [0, LAMP.y, -0.9], [0, 0, 0], 0.03);
  parts.box('dark', [0.29, 0.1, 0.66], [0, SEAT_TOP - 0.05, 0.24], [0, 0, 0], 0.05);
  parts.box('dark', [0.27, 0.13, 0.08], [0, SEAT_TOP + 0.05, 0.58], [0.25, 0, 0], 0.035);
  for (const x of [-0.12, 0, 0.12]) parts.tube('frame', 0.009, [x, 0.8, 0.62], [x, 0.8, 1.02]);
  parts.tube('frame', 0.012, [-0.21, 0.8, 1.02], [0.21, 0.8, 1.02]);
  parts.box('foil', [0.3, 0.17, 0.3], [-0.02, 0.9, 0.82], [0, 0, 0], 0.02);
  for (const x of [-0.1, 0.07]) parts.box('dark', [0.03, 0.18, 0.31], [x, 0.9, 0.82], [0, 0, 0], 0.005);

  parts.tube('frame', 0.012, [0.19, 0.7, 0.98], [0.2, 1.72, 1.0]);
  const dish = new SphereGeometry(0.3, 28, 6, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI).translate(0, 0.3, 0);
  parts.add('panel', dish, [0.2, 1.76, 1], [0.5, 0, -0.2]);
  parts.add('frame', new CylinderGeometry(0.005, 0.005, 0.18, 6).translate(0, 0.1, 0), [0.2, 1.76, 1], [0.5, 0, -0.2]);
  parts.add('orange', new SphereGeometry(0.016, 10, 8).translate(0, 0.19, 0), [0.2, 1.76, 1], [0.5, 0, -0.2]);
  return parts;
}

/** Stretches a rod of unit length along +Y between two points. */
function stretch(rod: Object3D, from: Vector3, to: Vector3) {
  const direction = to.clone().sub(from);
  const length = direction.length();
  rod.position.copy(from).addScaledVector(direction, 0.5);
  rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.divideScalar(length));
  rod.scale.y = length;
}

/** The place of a rider on the quad, for the body size. */
export interface Fit {
  /** The origin of the person in the quad frame. */
  origin: Vector3;
  /** The middle of the handlebar in the quad frame. */
  bar: Vector3;
  /** Half of the distance between the hands. */
  grip: number;
  /** The right ankle on its foot board. */
  foot: Vector3;
  /** The angle in rad that the rider leans forward. */
  lean: number;
}

/** Moves the handlebar to a comfortable distance, so that a child and an adult can hold it. */
export function fitRider(dims: Dims): Fit {
  const origin = new Vector3(0, SEAT_TOP + dims.limb * 0.9 - dims.hipY, SEAT_Z);
  const trunk = dims.spine + dims.chest * 0.86;
  const arm = dims.upperArm + dims.foreArm;
  const forward = arm * 0.72;
  const down = arm * 0.4;
  const shoulder = dims.hipY + trunk * Math.cos(RIDER_LEAN);
  const reach = trunk * Math.sin(RIDER_LEAN) + forward;
  const grip = Math.min(0.31, dims.shoulder + 0.09);
  const footX = Math.min(0.31, dims.hip + 0.175);
  const legHeight = SEAT_TOP + dims.limb * 0.6 - BOARD_TOP - dims.ankle;
  const legReach = (dims.thigh + dims.shin - dims.limb * 0.3) * 0.97;
  const footForward = Math.min(0.24, Math.sqrt(Math.max(0, legReach ** 2 - legHeight ** 2 - (footX - dims.hip) ** 2)));
  return {
    origin,
    bar: new Vector3(0, origin.y + shoulder - down, SEAT_Z - reach),
    grip,
    foot: new Vector3(footX, BOARD_TOP + dims.ankle, SEAT_Z - footForward),
    lean: RIDER_LEAN,
  };
}

export class QuadModel {
  readonly group = new Group();
  private wheels: { hub: Group; spin: Group; arms: Mesh[]; shock: Mesh; coil: Mesh }[];
  private bar = new Group();
  private column: Mesh;

  constructor() {
    const materials = createMaterials();
    chassisParts().build(this.group, materials);
    const rod = (radius: number, material: keyof Materials) => {
      const mesh = new Mesh(new CylinderGeometry(radius, radius, 1, 10), materials[material]);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const first = new Group();
    wheelParts().build(first, materials);
    this.wheels = WHEEL_PLACES.map(([side, end], i) => {
      const hub = new Group();
      fenderParts(side, end < 0).build(hub, materials);
      const spin = i === 0 ? first : first.clone();
      hub.add(spin);
      this.group.add(hub);
      return { hub, spin, arms: [rod(0.014, 'frame'), rod(0.014, 'frame'), rod(0.012, 'frame')], shock: rod(0.017, 'frame'), coil: rod(0.032, 'orange') };
    });
    new Parts()
      .tube('frame', 0.013, [-0.34, 0, 0.05], [-0.16, 0, 0], [0.16, 0, 0], [0.34, 0, 0.05])
      .tube('dark', 0.02, [-0.35, 0, 0.053], [-0.22, 0, 0.02])
      .tube('dark', 0.02, [0.22, 0, 0.02], [0.35, 0, 0.053])
      .box('dark', [0.17, 0.11, 0.025], [0, 0.045, -0.02], [-0.6, 0, 0], 0.012)
      .box('screen', [0.145, 0.085, 0.006], [0, 0.053, -0.008], [-0.6, 0, 0], 0.002)
      .build(this.bar, materials);
    this.group.add(this.bar);
    this.column = rod(0.02, 'frame');
    this.setBar(new Vector3(0, 1.08, -0.26));
    this.group.traverse((part) => (part.userData[NO_LAMP_SHADOW] = true));
  }

  setBar(place: Vector3): void {
    this.bar.position.copy(place);
    stretch(this.column, new Vector3(0, 0.72, -0.46), place);
  }

  update(quad: Quad, gravity: number): void {
    this.group.position.copy(quad.position);
    this.group.quaternion.copy(quad.orientation);
    this.bar.rotation.y = barTurn(quad);
    WHEEL_PLACES.forEach(([side, end], i) => {
      const { hub, spin, arms, shock, coil } = this.wheels[i]!;
      const wheel = quad.wheels[i]!;
      const y = WHEEL_RADIUS + wheel.lift - quad.restLift(gravity);
      hub.position.set(side * HALF_TRACK, y, end * HALF_BASE);
      hub.rotation.y = end < 0 ? quad.steer : -quad.steer * REAR_STEER;
      spin.rotation.x = wheel.spin;
      const inner = side * (HALF_TRACK - 0.1);
      const joint = new Vector3(inner, y - 0.05, end * HALF_BASE);
      stretch(arms[0]!, new Vector3(side * 0.2, 0.42, end * (HALF_BASE - 0.25)), joint);
      stretch(arms[1]!, new Vector3(side * 0.2, 0.42, end * (HALF_BASE + 0.05)), joint);
      stretch(arms[2]!, new Vector3(side * 0.18, 0.56, end * (HALF_BASE - 0.1)), new Vector3(inner, y + 0.06, end * HALF_BASE));
      const top = new Vector3(side * 0.17, 0.72, end * (HALF_BASE - 0.16));
      const bottom = joint.clone().lerp(new Vector3(side * 0.2, 0.42, end * (HALF_BASE - 0.1)), 0.3);
      stretch(shock, top, bottom);
      stretch(coil, top.clone().lerp(bottom, 0.12), top.clone().lerp(bottom, 0.68));
    });
  }
}

/** The angle in rad of the handlebar. */
export function barTurn(quad: Quad): number {
  return quad.steer * 0.7;
}
