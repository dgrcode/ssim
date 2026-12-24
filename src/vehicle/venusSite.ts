/** The structures of a launch site with a booster and without the Earth tower, in site frame coordinates. */
import { CylinderGeometry, Group, Mesh, RingGeometry, Vector3 } from 'three';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, SITES } from '../core/sites';
import { SHIP_LANDING_OFFSET } from './layout';
import { add, Beams, box, cylinder, mesh } from './geometry';
import type { Environment, Materials } from './materials';
import { createMoonSite } from './moonSite';

/** The foot of the crane, and the height of its turning arm. The arm has the same reach to the launch mount and to the ship. */
const MAST = new Vector3(-45, 0, -60);
const ARM_HEIGHT = 160;
const REACH = Math.hypot(MAST.x, MAST.z);
/** The height of the engine end of the ship while the crane carries it above the booster. */
const CARRY_HEIGHT = 96;
/** The direction of the arm while the crane waits. It is clear of the landing spot and of the launch mount. */
const PARK = -Math.PI;
/** The value of `t` at which the empty arm is back at `PARK`. */
export const CRANE_END = 1.35;

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The base, the launch mount, and the crane that puts the ship on the booster. */
export function createVenusSite(environment: Environment, materials: Materials) {
  const { group } = createMoonSite(environment, materials);
  const mount = SITES.venus!.mountHeight;
  const stacked = mount + BOOSTER_HEIGHT;

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cylinder(group, materials.gray, 0.8, mount, Math.sin(a) * 5.6, mount / 2, Math.cos(a) * 5.6, 10);
  }
  mesh(group, new RingGeometry(4.6, 7, 36).rotateX(-Math.PI / 2), materials.gray, 0, mount - 0.1, 0);
  mesh(group, new RingGeometry(12, 13, 48).rotateX(-Math.PI / 2), materials.yellow, SHIP_LANDING_OFFSET, 0.14, 0);

  const tower = new Beams();
  tower.lattice(MAST.x, MAST.z, 4, 0, ARM_HEIGHT, 8, 0.45);
  tower.build(group, materials.gray);

  const arm = add(group, new Group(), MAST.x, ARM_HEIGHT, MAST.z);
  box(arm, materials.yellow, [3, 3, REACH + 30], 0, 1.5, REACH / 2 - 11);
  box(arm, materials.gray, [8, 6, 9], 0, 0, -20);
  box(arm, materials.gray, [5, 4, 5], 0, -1, 0);
  const cable = new Mesh(new CylinderGeometry(0.25, 0.25, 1, 8), materials.gray);
  const hook = box(arm, materials.yellow, [3, 1.6, 3], 0, 0, REACH);
  arm.add(cable);

  const from = Math.atan2(SHIP_LANDING_OFFSET - MAST.x, -MAST.z);
  const to = Math.atan2(-MAST.x, -MAST.z);
  const ship = new Vector3();

  return {
    group,
    /**
     * Poses the crane. `t` goes from 0 (the ship on the ground) to 1 (the ship on the booster), and then to `CRANE_END`
     * (the empty arm moves away). `null` parks the crane. The result is the position of the engine end of the ship.
     */
    set(t: number | null): Vector3 {
      const x = t ?? 0;
      const reached = from + (to - from) * smooth((x - 0.35) / 0.4);
      const angle = t === null ? PARK : x < 0.15 ? PARK + (from - PARK) * smooth(x / 0.15) : reached + (PARK - to) * smooth((x - 1) / (CRANE_END - 1));
      const height = x < 0.75 ? CARRY_HEIGHT * smooth((x - 0.15) / 0.2) : CARRY_HEIGHT + (stacked - CARRY_HEIGHT) * smooth((x - 0.75) / 0.25);
      const at = x < 0.15 ? from : Math.min(reached, to);
      ship.set(MAST.x + Math.sin(at) * REACH, height, MAST.z + Math.cos(at) * REACH);
      arm.rotation.y = angle;
      const end = t === null || t >= 1 ? ARM_HEIGHT - 8 : height + SHIP_HEIGHT;
      hook.position.y = end - ARM_HEIGHT;
      cable.scale.y = ARM_HEIGHT - end;
      cable.position.set(0, (end - ARM_HEIGHT) / 2, REACH);
      return ship;
    },
  };
}
