/** The structures of the Earth launch site, in site frame coordinates. */
import { CircleGeometry, CylinderGeometry, ConeGeometry, DoubleSide, Group, RingGeometry, SphereGeometry, Vector3 } from 'three';
import { SITES } from '../core/sites';
import { add, Beams, box, cylinder, mergeByMaterial, mesh } from './geometry';
import { BRIDGE_END, BRIDGE_START, BRIDGE_WIDTH, EARTH_LANDING_SPOT, SHIP_LANDING_SPOT, TOWER_POSITION, TOWER_WIDTH } from './layout';
import { mapped, paint, type Environment, type Materials } from './materials';
import { slabTexture } from './textures';

export const TOWER_HEIGHT = 146;
const ARM_HEIGHT = SITES.earth!.mountHeight + 113;
const DISCONNECT_HEIGHT = SITES.earth!.mountHeight + 47;

/** The places that release cold gas, as x, y, z in m, and the number of puffs each second. */
export const QUICK_DISCONNECT_VENTS: readonly (readonly [number, number, number, number])[] = [
  [-7.6, DISCONNECT_HEIGHT - 1, -7, 26],
  [-6.4, DISCONNECT_HEIGHT + 22, -18, 16],
];

export function createEarthSite(environment: Environment, materials: Materials) {
  const group = new Group();
  const mount = SITES.earth!.mountHeight;

  const slabs = slabTexture(48, 6, [150, 140, 122]);
  const spots = [EARTH_LANDING_SPOT, SHIP_LANDING_SPOT];
  const pad = (radius: number, x: number, z: number, y: number, tint = 0xffffff) => {
    const texture = slabs.clone();
    texture.repeat.set((radius * 2) / 48, (radius * 2) / 48);
    const material = mapped(environment, texture);
    material.color.set(tint);
    mesh(group, new CircleGeometry(radius, 64).rotateX(-Math.PI / 2), material, x, y, z).castShadow = false;
  };
  pad(125, 0, -10, 0.1);
  for (const spot of spots) pad(30, spot.x, spot.z, 0.14, 0xb8b8b8);
  box(group, materials.gray, [70, 0.08, 14], -90, 0.06, 12);
  box(group, materials.gray, [70, 0.08, 14], 90, 0.06, 12);

  const scorch = paint(environment, { color: 0x1c1a18, roughness: 1 });
  scorch.transparent = true;
  scorch.opacity = 0.55;
  mesh(group, new CircleGeometry(16, 48).rotateX(-Math.PI / 2), scorch, 0, 0.16, 0).castShadow = false;
  for (const spot of spots) {
    for (const [radius, width] of [[24, 1], [10, 0.8]] as const) {
      mesh(group, new RingGeometry(radius - width, radius, 64).rotateX(-Math.PI / 2), materials.yellow, spot.x, 0.18, spot.z);
    }
  }

  const ring = (inner: number, outer: number, y0: number, y1: number) => {
    const side = paint(environment, { color: 0x4a4e54, metalness: 0.7, roughness: 0.5, side: DoubleSide });
    for (const r of [inner, outer]) mesh(group, new CylinderGeometry(r, r, y1 - y0, 64, 1, true), side, 0, (y0 + y1) / 2, 0);
    for (const y of [y0, y1]) mesh(group, new RingGeometry(inner, outer, 64).rotateX(-Math.PI / 2), side, 0, y, 0);
  };
  ring(4.7, 7.6, mount - 3.2, mount - 0.05);
  const steelwork = new Beams();
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    cylinder(group, materials.gray, 1.15, mount - 3, x * 7.2, (mount - 3) / 2, z * 7.2, 20);
    box(group, materials.tower, [3.4, 1.2, 3.4], x * 7.2, 0.6, z * 7.2);
    box(group, materials.black, [0.7, 1, 0.7], x * 5.1, mount - 0.5, z * 5.1);
    const b = a + Math.PI / 3;
    steelwork.add([x * 7.2, 4, z * 7.2], [Math.sin(b) * 7.2, mount - 4, Math.cos(b) * 7.2], 0.35);
    steelwork.add([x * 7.2, mount - 1, z * 7.2], [Math.sin(b) * 7.2, mount - 1, Math.cos(b) * 7.2], 0.3);
  }
  mesh(group, new ConeGeometry(5, 4, 4, 1, false, Math.PI / 4), materials.steelDark, 0, 2, 0);

  const { x: tx, z: tz } = TOWER_POSITION;
  const half = TOWER_WIDTH / 2;
  const deck = BRIDGE_START.y;
  steelwork.lattice(tx, tz, TOWER_WIDTH, 0, TOWER_HEIGHT, 8.6, 0.75, (side, y) => side === 2 && y > deck - 9 && y < deck + 3);
  for (const x of [-1.5, 1.5]) for (const z of [-4.5, -1.5]) steelwork.add([tx + x, 0, tz + z], [tx + x, TOWER_HEIGHT, tz + z], 0.22);
  for (let y = 8.6; y < TOWER_HEIGHT; y += 8.6) {
    box(group, materials.gray, [TOWER_WIDTH, 0.25, 2.2], tx, y, tz - half + 1.3);
  }
  box(group, materials.gray, [TOWER_WIDTH, 0.3, TOWER_WIDTH], tx, deck - 0.2, tz);
  box(group, materials.white, [3.4, 3.4, 3], tx, deck + 1.8, tz - 3);
  box(group, materials.warm, [1.6, 2.4, 0.08], tx, deck + 1.3, tz - 1.47);
  box(group, materials.tower, [TOWER_WIDTH + 1, 3, TOWER_WIDTH + 1], tx, TOWER_HEIGHT + 1.5, tz);
  steelwork.add([tx, TOWER_HEIGHT + 3, tz], [tx, TOWER_HEIGHT + 17, tz], 0.35);
  steelwork.add([tx - 4, TOWER_HEIGHT + 3, tz], [tx, TOWER_HEIGHT + 12, tz], 0.18);
  steelwork.add([tx + 4, TOWER_HEIGHT + 3, tz], [tx, TOWER_HEIGHT + 12, tz], 0.18);
  mesh(group, new SphereGeometry(0.5, 12, 8), materials.red, tx, TOWER_HEIGHT + 17.4, tz);
  for (let y = 20; y < TOWER_HEIGHT; y += 17.2) {
    for (const sx of [-half, half]) box(group, materials.lamp, [0.45, 0.45, 0.45], tx + sx, y, tz + half + 0.4);
  }

  const arms = [-1, 1].map((side) => {
    const pivot = add(group, new Group(), tx + side * (half + 0.6), ARM_HEIGHT, tz + half);
    const beams = new Beams();
    const length = 31;
    for (const y of [0, 2.6]) for (const x of [-0.7, 0.7]) beams.add([x, y, 0], [x, y, length], 0.4);
    for (let z = 0; z <= length; z += 3.1) {
      for (const x of [-0.7, 0.7]) beams.add([x, 0, z], [x, 2.6, z], 0.22);
      for (const y of [0, 2.6]) beams.add([-0.7, y, z], [0.7, y, z], 0.22);
      if (z + 3.1 <= length + 0.1) for (const x of [-0.7, 0.7]) beams.add([x, 0, z], [x, 2.6, z + 3.1], 0.18);
    }
    beams.build(pivot, materials.tower);
    box(pivot, materials.black, [0.5, 0.6, length * 0.55], -side * 0.9, 2.6, length * 0.68);
    box(pivot, materials.gray, [2.4, 4.6, 2], 0, 1.3, 0);
    return { pivot, side };
  });

  const bridge = add(group, new Group(), BRIDGE_START.x, BRIDGE_START.y, BRIDGE_START.z);
  const length = BRIDGE_END.z - BRIDGE_START.z;
  const edge = BRIDGE_WIDTH / 2;
  box(bridge, materials.gray, [BRIDGE_WIDTH + 0.3, 0.18, length], 0, -0.09, length / 2);
  box(bridge, materials.yellow, [0.12, 0.03, length], -edge + 0.12, 0.015, length / 2);
  box(bridge, materials.yellow, [0.12, 0.03, length], edge - 0.12, 0.015, length / 2);
  const rails = new Beams();
  for (const x of [-edge - 0.08, edge + 0.08]) {
    for (const y of [0.55, 1.15]) rails.add([x, y, 0], [x, y, length], 0.08);
    rails.add([x, 2.7, 0], [x, 2.7, length - 0.4], 0.14);
    rails.add([x, -1.3, 0], [x, -1.3, length - 1], 0.16);
    for (let z = 0; z < length - 0.3; z += 1.7) {
      rails.add([x, -1.3, z], [x, 2.7, z], 0.09);
      if (z + 1.7 < length - 0.3) rails.add([x, -1.3, z], [x, -0.1, z + 1.7], 0.07);
    }
  }
  for (let z = 0; z < length - 0.3; z += 1.7) rails.add([-edge - 0.08, 2.7, z], [edge + 0.08, 2.7, z], 0.09);
  rails.build(bridge, materials.white);
  box(bridge, materials.gray, [BRIDGE_WIDTH + 0.4, 0.1, length - 0.6], 0, 2.82, (length - 0.6) / 2);
  for (const x of [-edge - 0.1, edge + 0.1]) box(bridge, materials.white, [0.06, 0.5, length - 0.1], x, 0.25, length / 2);
  for (let z = 1.7; z < length; z += 3.4) box(bridge, materials.lamp, [0.5, 0.08, 0.2], 0, 2.65, z);

  const disconnect = add(group, new Group(), -6.2, DISCONNECT_HEIGHT, tz + half);
  const reach = -half - tz - 4.2;
  const truss = new Beams();
  for (const x of [-1.3, 1.3]) {
    for (const y of [0, 2.4]) truss.add([x, y, 0], [x, y, reach], 0.3);
    for (let z = 0; z < reach; z += 2.4) truss.add([x, 0, z], [x, 2.4, Math.min(z + 2.4, reach)], 0.16).add([x, 0, z], [x, 2.4, z], 0.2);
  }
  for (let z = 0; z <= reach; z += 2.4) truss.add([-1.3, 2.4, z], [1.3, 2.4, z], 0.18).add([-1.3, 0, z], [1.3, 0, z], 0.18);
  truss.build(disconnect, materials.tower);
  box(disconnect, materials.gray, [3.2, 0.3, 4], 0, 2.7, reach - 2);
  box(disconnect, materials.steelDark, [3, 2.6, 1.6], 0.8, 1.2, reach);

  const tank = (x: number, z: number, radius: number, height: number) => {
    cylinder(group, materials.white, radius, height, x, height / 2 + 1, z, 40);
    mesh(group, new SphereGeometry(radius, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1), materials.white, x, height + 1, z);
    cylinder(group, materials.gray, radius + 0.15, 1, x, 0.5, z, 40);
    for (const y of [0.35, 0.7]) cylinder(group, materials.gray, radius + 0.08, 0.25, x, 1 + height * y, z, 40);
    for (const dx of [-0.35, 0.35]) steelwork.add([x + dx, 0, z + radius + 0.2], [x + dx, height + 2, z + radius + 0.2], 0.09);
  };
  for (let i = 0; i < 4; i++) tank(62 + i * 12, -72, 5, 30 - (i % 2) * 3);
  for (let i = 0; i < 3; i++) tank(68 + i * 12, -92, 4.5, 24);
  for (let i = 0; i < 3; i++) {
    const sphere = mesh(group, new SphereGeometry(5.5, 32, 20), materials.white, 120 + (i % 2) * 4, 7, -55 + i * 15);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]] as const) steelwork.add([sphere.position.x + dx, 0, sphere.position.z + dz], [sphere.position.x + dx * 0.9, 6, sphere.position.z + dz * 0.9], 0.5);
  }
  for (const z of [-60, -58.5]) {
    steelwork.add([98, 2, z], [6, 2, z], 0.7);
    steelwork.add([6, 2, z], [6, 2, -8], 0.7);
    for (let x = 6; x <= 98; x += 11.5) steelwork.add([x, 0, z], [x, 2, z], 0.3);
  }

  for (const [x, z] of [[-55, 48], [58, 50], [-75, -70], [45, -45]] as const) {
    steelwork.lattice(x, z, 1.4, 0, 34, 3.4, 0.18);
    box(group, materials.tower, [5, 2, 0.6], x, 35, z);
    for (const dx of [-1.8, -0.6, 0.6, 1.8]) {
      box(group, materials.lamp, [0.8, 0.9, 0.12], x + dx, 35, z - Math.sign(z) * 0.36);
    }
  }

  const crane = add(group, new Group(), -68, 0, 22);
  for (const x of [-4, 4]) box(crane, materials.black, [2.2, 2, 13], x, 1, 0);
  box(crane, materials.orange, [8, 2.4, 9], 0, 3.2, 0);
  box(crane, materials.orange, [6, 3.4, 4.5], -0.5, 6, -4);
  box(crane, materials.glass, [2.2, 1.6, 2.4], 3, 5.2, 2.8);
  box(crane, materials.gray, [7, 3, 3], 0, 5.4, -8);
  const boom = new Beams();
  const jib = new Group();
  crane.add(jib);
  jib.position.set(0, 4.4, 3);
  jib.rotation.x = 0.3;
  boom.lattice(0, 0, 2, 0, 92, 4, 0.34);
  boom.build(jib, materials.orange);
  const tip = new Vector3(0, 92, 0).applyEuler(jib.rotation).add(jib.position);
  steelwork.add([-68 + tip.x, tip.y, 22 + tip.z], [-68 + tip.x, 30, 22 + tip.z], 0.14);
  steelwork.add([-68 + tip.x, tip.y, 22 + tip.z], [-68, 7, 13], 0.12);
  box(group, materials.yellow, [1.4, 2.2, 1.4], -68 + tip.x, 29, 22 + tip.z);

  for (const [x, z, w, d, h] of [[-95, 60, 26, 14, 9], [-60, 75, 12, 10, 6], [96, 58, 18, 10, 5]] as const) {
    box(group, materials.white, [w, h, d], x, h / 2, z);
    box(group, materials.gray, [w + 0.8, 0.6, d + 0.8], x, h + 0.3, z);
    for (let i = 2; i < w - 1; i += 3.5) box(group, materials.warm, [1.8, 1.2, 0.1], x - w / 2 + i, h * 0.55, z - d / 2 - 0.05);
  }

  const lights = new Beams();
  for (const spot of spots) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = spot.x + Math.sin(a) * 28;
      const z = spot.z + Math.cos(a) * 28;
      lights.add([x, 0, z], [x, 0.7, z], 0.6);
    }
  }
  lights.build(group, materials.lamp);

  const stand = (x: number, z: number) => {
    cylinder(group, materials.tower, 5.6, 3, x, 1.5, z, 8);
    return new Vector3(x, 3, z);
  };
  const spares = [stand(-72, -50), stand(-92, -34), stand(-90, -68)];

  steelwork.build(group, materials.tower);
  const movers = [bridge, disconnect, ...arms.map((a) => a.pivot)];
  mergeByMaterial(group, movers);
  for (const moving of movers) mergeByMaterial(moving);

  return {
    group,
    /** The places of the engine ends of the spare boosters. */
    spares,
    /** Each value is from 0 to 1: the bridge extends, the catch arms close, and the arm at the booster moves away. */
    set(bridgeExtension: number, armsClosed: number, disconnected: number): void {
      disconnect.rotation.y = -disconnected * 0.9;
      bridge.rotation.y = (1 - bridgeExtension) * 1.75;
      for (const { pivot, side } of arms) pivot.rotation.y = -side * (-0.62 + armsClosed * 0.68);
    },
  };
}
