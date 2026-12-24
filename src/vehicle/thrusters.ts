/** The cold gas thrusters that turn the ship and the booster in space. */
import { type CanvasTexture, Group, Vector3 } from 'three';
import { createGlow, createPlume } from './plumes';

export interface ThrusterPlaces {
  /** The heights in m of the two rings of thrusters. Their jets go in opposite directions, so that they turn the vehicle. */
  top: number;
  base: number;
  /** The distance in m from the axis to a thruster of each ring. */
  topRadius: number;
  baseRadius: number;
}

/** The length in m of a jet at full power, and the size of a roll jet relative to the others. */
const LENGTH = 30;
const ROLL_SIZE = 0.5;

const DOWN = new Vector3(0, -1, 0);

export function createThrusters(puff: CanvasTexture, { top, base, topRadius, baseRadius }: ThrusterPlaces) {
  const group = new Group();
  const jet = (position: Vector3, direction: Vector3, height: number, size: number) => {
    const plume = createPlume(0xffffff, 0xbfd0e6, { brightness: 1.5, falloff: 1.3, hideEndOn: true });
    const cloud = createGlow(puff, 0xdfe8f5);
    plume.mesh.position.copy(position).setY(height);
    cloud.sprite.position.copy(plume.mesh.position).addScaledVector(direction, LENGTH * size * 0.25);
    plume.mesh.quaternion.setFromUnitVectors(DOWN, direction);
    group.add(plume.mesh, cloud.sprite);
    /** The torque that the jet gives, with the length 1. */
    return { plume, cloud, size, torque: new Vector3().crossVectors(direction, position).normalize() };
  };
  const turning = ([[top, topRadius], [base, baseRadius]] as const).flatMap(([height, radius]) => [0, 1, 2, 3].map((i) => {
    const direction = new Vector3(Math.sin((i * Math.PI) / 2), 0, Math.cos((i * Math.PI) / 2)).round();
    const middle = (top + base) / 2;
    return jet(direction.clone().multiplyScalar(radius).setY(height - middle), direction, height, 1);
  }));
  const rolling = [1, -1].flatMap((side) => [1, -1].map((turn) => jet(new Vector3(0, 0, side * topRadius), new Vector3(turn, 0, 0), top, ROLL_SIZE)));
  const jets = [...turning, ...rolling];

  return {
    group,
    /** `torque` is in the axes of the vehicle. Its length is the power, from 0 to 1. */
    set(torque: Vector3, time: number) {
      jets.forEach(({ plume, cloud, size, torque: own }, i) => {
        const power = Math.max(0, torque.dot(own));
        const flicker = 1 + 0.08 * Math.sin(time * 53 + i * 2) + 0.06 * Math.sin(time * 31 + i);
        const strength = power < 0.04 ? 0 : (0.35 + 0.65 * power) * flicker;
        plume.set({ radius: 0.35 * size, endRadius: 6.5 * size, length: LENGTH * size * strength, intensity: strength, diamonds: 0, spacing: 1 }, time);
        cloud.set(LENGTH * size * 0.6 * strength, 0.65 * strength);
      });
    },
  };
}
