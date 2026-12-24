/** The cold gas thrusters that turn the booster in space. */
import { Group, Vector3 } from 'three';
import { BOOSTER_HEIGHT } from '../core/sites';
import { HULL_RADIUS } from './logic';
import { createPlume } from './plumes';

/** The heights in m of the two rings of thrusters. Their jets go in opposite directions, so that they turn the booster. */
const TOP = BOOSTER_HEIGHT - 10;
const BASE = 3;

export function createThrusters() {
  const group = new Group();
  const jets = [TOP, BASE].flatMap((height) => [0, 1, 2, 3].map((i) => {
    const angle = (i * Math.PI) / 2;
    const direction = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    const plume = createPlume(0xffffff, 0xbfd0e6, { brightness: 1.5, falloff: 1.3 });
    plume.mesh.position.copy(direction).multiplyScalar(HULL_RADIUS + (height === BASE ? 0.9 : 0.1)).setY(height);
    plume.mesh.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), direction);
    group.add(plume.mesh);
    return { plume, direction, side: height === TOP ? 1 : -1 };
  }));
  const force = new Vector3();

  return {
    group,
    /** `torque` is in the axes of the booster. Its length is the power, from 0 to 1. */
    set(torque: Vector3, time: number) {
      force.set(0, 1, 0).cross(torque);
      jets.forEach(({ plume, direction, side }, i) => {
        const power = Math.max(0, force.dot(direction) * side);
        const flicker = 1 + 0.08 * Math.sin(time * 53 + i * 2) + 0.06 * Math.sin(time * 31 + i);
        const strength = power < 0.04 ? 0 : (0.35 + 0.65 * power) * flicker;
        plume.set({ radius: 0.35, endRadius: 6.5, length: 30 * strength, intensity: strength, diamonds: 0, spacing: 1 }, time);
      });
    },
  };
}
