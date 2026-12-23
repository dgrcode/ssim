/** The structures of the Moon launch site, in site frame coordinates. */
import { CapsuleGeometry, CircleGeometry, DoubleSide, Group, RingGeometry, SphereGeometry, TorusGeometry } from 'three';
import { add, Beams, box, cylinder, mergeByMaterial, mesh } from './geometry';
import { MOON_PAD_RADIUS } from './layout';
import { mapped, paint, type Environment, type Materials } from './materials';
import { slabTexture } from './textures';

export function createMoonSite(environment: Environment, materials: Materials) {
  const group = new Group();
  const slabs = slabTexture(48, 4, [112, 110, 108]);
  slabs.repeat.set((MOON_PAD_RADIUS * 2) / 48, (MOON_PAD_RADIUS * 2) / 48);
  mesh(group, new CircleGeometry(MOON_PAD_RADIUS, 72).rotateX(-Math.PI / 2), mapped(environment, slabs), 0, 0.1, 0).castShadow = false;
  for (const [outer, width] of [[MOON_PAD_RADIUS - 1.5, 1], [13, 0.7]] as const) {
    mesh(group, new RingGeometry(outer - width, outer, 72).rotateX(-Math.PI / 2), materials.yellow, 0, 0.14, 0);
  }
  const frame = new Beams();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = Math.sin(a) * (MOON_PAD_RADIUS + 1);
    const z = Math.cos(a) * (MOON_PAD_RADIUS + 1);
    cylinder(group, materials.gray, 0.35, 0.8, x, 0.4, z, 8);
    mesh(group, new SphereGeometry(0.3, 8, 6), i % 2 ? materials.lamp : materials.warm, x, 1, z);
  }

  const habitat = (x: number, z: number, length: number, angle: number) => {
    const holder = add(group, new Group(), x, 0, z);
    holder.rotation.y = angle;
    mesh(holder, new CapsuleGeometry(3.2, length, 8, 32).rotateZ(Math.PI / 2), materials.white, 0, 3.6, 0);
    for (let dx = -length / 2; dx <= length / 2; dx += length / 3) {
      mesh(holder, new TorusGeometry(3.22, 0.16, 8, 32).rotateY(Math.PI / 2), materials.gray, dx, 3.6, 0);
      box(holder, materials.gray, [0.6, 1.4, 6], dx, 0.5, 0);
    }
    for (let dx = -length / 2 + 1.5; dx < length / 2; dx += 2.6) {
      for (const side of [-1, 1]) box(holder, materials.warm, [0.8, 0.7, 0.12], dx, 4.2, side * 3.17);
    }
  };
  habitat(62, -18, 12, 1.35);
  habitat(64, 8, 10, 1.75);
  habitat(78, -4, 14, 0.1);

  const shell = paint(environment, { color: 0xbdb9b0, roughness: 0.85, side: DoubleSide });
  for (const [x, z, r] of [[58, 34, 8], [80, 24, 6]] as const) {
    mesh(group, new SphereGeometry(r, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), shell, x, 0.2, z);
    mesh(group, new TorusGeometry(r, 0.4, 8, 48).rotateX(Math.PI / 2), materials.gray, x, 0.4, z);
    for (let i = 0; i < 6; i++) mesh(group, new TorusGeometry(r + 0.04, 0.09, 6, 32, Math.PI).rotateY((i * Math.PI) / 6), materials.gray, x, 0.2, z);
    box(group, materials.gray, [2.4, 2.8, 2], x - r, 1.4, z);
    box(group, materials.warm, [0.1, 2, 1.2], x - r - 1.05, 1.2, z);
  }

  for (let i = 0; i < 3; i++) {
    const x = -55 - (i % 2) * 3;
    const z = -20 + i * 12;
    mesh(group, new CapsuleGeometry(3, 7, 8, 24), materials.gold, x, 8, z);
    for (const [dx, dz] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]] as const) frame.add([x + dx, 0, z + dz], [x + dx * 0.7, 6, z + dz * 0.7], 0.35);
  }

  for (let i = 0; i < 6; i++) {
    const x = -38 + i * 13;
    frame.add([x, 0, -68], [x, 4.4, -68], 0.4);
    const panel = box(group, materials.solar, [10, 5.2, 0.15], x, 5.4, -68);
    panel.rotation.x = -0.35;
    for (let k = -4; k <= 4; k += 2) box(panel, materials.gray, [0.08, 5.2, 0.05], k, 0, 0.1);
  }

  frame.lattice(-48, 42, 2, 0, 22, 2.75, 0.2);
  const dish = add(group, new Group(), -48, 23.5, 42);
  dish.rotation.set(-0.7, 0.6, 0);
  mesh(dish, new SphereGeometry(5, 32, 8, 0, Math.PI * 2, 0, 0.6).rotateX(Math.PI), shell, 0, 4.4, 0);
  cylinder(dish, materials.gray, 0.12, 4, 0, 1.4, 0, 8);
  mesh(group, new SphereGeometry(0.35, 8, 6), materials.red, -46.9, 22.6, 43.1);

  frame.build(group, materials.gray);
  mergeByMaterial(group);
  return { group };
}
