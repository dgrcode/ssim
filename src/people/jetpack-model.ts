import { CylinderGeometry, Group, LatheGeometry, Quaternion, Shape, ExtrudeGeometry, SphereGeometry, Vector2, Vector3, type CanvasTexture } from 'three';
import { createGlow, createPlume } from '../vehicle/plumes';
import { shoulderHeight, type Dims } from './dims';
import { createMaterials, Parts } from './quad-model';

const DOWN = new Vector3(0, -1, 0);
/** The length in m of the inner and the outer part of one wing. The outer part slides into the inner part. */
const INNER = 0.8;
const OUTER = 0.7;
const THICKNESS = 0.022;
/** The largest angle in rad between a nozzle and the axis of the body. */
const GIMBAL = 0.6;

/** A flat wing part along +X, with its chord along Y. */
function panel(length: number, root: number, tip: number, sweep: number): ExtrudeGeometry {
  const shape = new Shape()
    .moveTo(0, root * 0.35).lineTo(length, root * 0.35 - sweep).lineTo(length, root * 0.35 - sweep - tip).lineTo(0, -root * 0.65).closePath();
  return new ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 2 }).translate(0, 0, -THICKNESS / 2);
}

/** What the jetpack shows. */
export interface JetpackLook {
  /** From 0 (folded) to 1 (open). */
  wings: number;
  /** The direction of the jets in the frame of the body. The length is the power, from 0 to 1. */
  jets: Vector3;
  /** From 0 (vacuum) to 1 (the air of the Earth, or more). */
  air: number;
  time: number;
}

/** The jetpack on the back of the captain. The origin is the joint between the spine and the chest. */
export class JetpackModel {
  readonly group = new Group();
  private sides: { wing: Group; outer: Group; nozzle: Group; open: Quaternion; folded: Quaternion }[];
  private flames: { plume: ReturnType<typeof createPlume>; core: ReturnType<typeof createPlume>; glow: ReturnType<typeof createGlow> }[] = [];

  private readonly size: number;
  /** The frames in which the jets are almost invisible, so that their shaders are ready before the first flight. */
  private warm = 3;

  /** `winged` adds the wings. */
  constructor(dims: Dims, puff: CanvasTexture, readonly winged: boolean) {
    const { torsoWidth: w, torsoDepth, chest: c, upperArm } = dims;
    const materials = createMaterials();
    const size = (this.size = w / 0.17);
    const z = torsoDepth + w * 0.32;
    const back = torsoDepth + w * 0.1;
    const x = w * 1.42;
    const frame = new Parts();
    for (const y of [c * 0.95, c * 0.02]) frame.tube('frame', 0.012 * size, [-x, y, z], [-x * 0.6, y, back], [x * 0.6, y, back], [x, y, z]);
    this.sides = [-1, 1].map((s) => {
      const tank = 0.052 * size;
      const height = c * 0.72;
      frame.add('panel', new CylinderGeometry(tank, tank, height, 24), [s * x, c * 0.48, z]);
      for (const [y, turn] of [[c * 0.48 + height / 2, 0], [c * 0.48 - height / 2, Math.PI]] as const) {
        frame.add('orange', new SphereGeometry(tank, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * x, y, z], [turn, 0, 0]);
      }
      for (const y of [c * 0.26, c * 0.7]) frame.add('dark', new CylinderGeometry(tank * 1.06, tank * 1.06, 0.018 * size, 24), [s * x, y, z]);
      const hand = shoulderHeight(dims) - upperArm + c * 0.025;
      frame.tube('frame', 0.011 * size, [s * x, c * 0.08, z], [s * x * 1.12, hand - 0.05 * size, 0], [s * x * 1.12, hand - 0.045 * size, -0.2 * size]);
      frame.add('dark', new CylinderGeometry(0.014 * size, 0.017 * size, 0.09 * size, 12), [s * x * 1.12, hand, -0.21 * size], [-0.2, 0, 0]);

      const nozzle = new Group();
      nozzle.position.set(s * x, c * 0.02, z);
      const bell = [[0.018, 0], [0.02, -0.02], [0.034, -0.05], [0.043, -0.085]].map(([r, y]) => new Vector2(r! * size, y! * size));
      new Parts().add('titanium', new LatheGeometry(bell, 24)).add('dark', new SphereGeometry(0.026 * size, 16, 10)).build(nozzle, materials);
      const flame = {
        plume: createPlume(0xf2f5ff, 0x9fb4ea, { brightness: 1.7, falloff: 1.5 }),
        core: createPlume(0xffffff, 0xffc880, { solid: true, brightness: 4, falloff: 0.9 }),
        glow: createGlow(puff, 0xbfd4ff),
      };
      for (const part of [flame.plume.mesh, flame.core.mesh, flame.glow.sprite]) {
        part.position.y = -0.08 * size;
        nozzle.add(part);
      }
      this.flames.push(flame);
      this.group.add(nozzle);

      const wing = new Group();
      const outer = new Group();
      wing.position.set(s * (x + tank * 0.6), c * 0.78, z + tank * 0.9);
      if (winged) {
        const inner = new Parts().add('panel', panel(INNER * size, 0.52 * size, 0.42 * size, 0.06 * size));
        inner.add('orange', panel(0.05 * size, 0.53 * size, 0.527 * size, 0.004 * size));
        inner.add('frame', new CylinderGeometry(0.02 * size, 0.02 * size, 0.3 * size, 14), [0, -0.03 * size, 0]);
        inner.build(wing, materials);
        new Parts().add('panel', panel(OUTER * size, 0.4 * size, 0.24 * size, 0.09 * size).scale(1, 1, 0.55))
          .add('orange', panel(0.07 * size, 0.245 * size, 0.225 * size, 0.012 * size).scale(1, 1, 0.65), [OUTER * size, -0.055 * size, 0]).build(outer, materials);
        wing.add(outer);
      }
      this.group.add(wing);
      const mirror = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s < 0 ? Math.PI : 0);
      return {
        wing, outer, nozzle, open: mirror,
        folded: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -s * Math.PI / 2).multiply(mirror).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -s * Math.PI / 2)),
      };
    });
    frame.build(this.group, materials);
  }

  update({ wings, jets, air, time }: JetpackLook): void {
    const turn = Math.min(1, wings * 1.6);
    const slide = Math.max(0, wings * 2.2 - 1.2);
    const ease = (t: number) => t * t * (3 - 2 * t);
    const power = Math.min(1, jets.length());
    const direction = power > 0.001 ? jets.clone().normalize() : DOWN.clone();
    const angle = direction.angleTo(DOWN);
    const least = this.warm > 0 ? 0.003 : 0;
    this.warm--;
    const aim = new Quaternion().setFromUnitVectors(DOWN, direction);
    if (angle > GIMBAL) aim.slerp(new Quaternion(), 1 - GIMBAL / angle);
    this.sides.forEach(({ wing, outer, nozzle, open, folded }, i) => {
      wing.quaternion.slerpQuaternions(folded, open, ease(turn));
      outer.position.x = this.size * INNER * (0.1 + 0.86 * ease(slide));
      nozzle.quaternion.copy(aim);
      const flicker = 1 + 0.07 * Math.sin(time * 61 + i * 2) + 0.05 * Math.sin(time * 37 + i);
      const strength = power < 0.01 ? 0 : (0.3 + 0.7 * power) * flicker;
      const thin = 1 - air;
      const { plume, core, glow } = this.flames[i]!;
      plume.set({ radius: 0.036, endRadius: 0.07 + 0.2 * thin, length: (0.9 + 0.5 * thin) * strength, intensity: Math.max(least, strength * (0.9 - 0.4 * thin)), diamonds: air * 0.7, spacing: 0.13 }, time);
      core.set({ radius: 0.03, endRadius: 0.012 + 0.05 * thin, length: (0.42 - 0.12 * thin) * strength, intensity: Math.max(least, strength * 0.9), diamonds: 0, spacing: 1 }, time);
      glow.set(0.42 * strength, Math.max(least, 0.45 * strength));
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((part) => (part as { geometry?: { dispose(): void } }).geometry?.dispose());
  }
}
