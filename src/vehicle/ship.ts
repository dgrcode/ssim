/** The model of the ship. */
import {
  CylinderGeometry, DoubleSide, BackSide, ExtrudeGeometry, Group, Shape, CircleGeometry, TorusGeometry, Vector3, Mesh, type BufferGeometry,
} from 'three';
import { SHIP_HEIGHT } from '../core/sites';
import { SHIP_DOOR_HEIGHT, SHIP_DOOR_LOCAL, SHIP_DOOR_WIDTH } from './layout';
import { HULL_RADIUS as R, NOSE_BASE, shipRadiusAt } from './logic';
import { add, box, cylinder, hullPatch, lathe, mesh, stretch } from './geometry';
import { paint, textured, type Environment, type Materials } from './materials';
import { STEEL_PATCH, TILE_PATCH, hullTextures, steelPatchTextures, tilePatchTextures } from './textures';

/** The place of an engine nozzle exit in local axes. */
export interface Nozzle {
  x: number;
  z: number;
  radius: number;
}

export const ENGINE_EXIT_Y = 0.35;

export const SHIP_NOZZLES: readonly Nozzle[] = [0, 1, 2].flatMap((i) => {
  const inner = (i * 2 * Math.PI) / 3;
  const outer = inner + Math.PI / 3;
  return [
    { x: Math.sin(inner) * 1.05, z: Math.cos(inner) * 1.05, radius: 0.65 },
    { x: Math.sin(outer) * 2.95, z: Math.cos(outer) * 2.95, radius: 1.15 },
  ];
});

/** The shape of an engine bell. The nozzle exit is at y = 0. */
export function bellGeometry(radius: number, length: number): BufferGeometry {
  const profile: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    profile.push([radius * (1 - 0.7 * Math.pow(t, 1.7)), t * length]);
  }
  profile.push([radius * 0.42, length * 1.07], [radius * 0.3, length * 1.15]);
  return lathe(profile, length, 32);
}

export function createShip(environment: Environment, materials: Materials, detail: number) {
  const group = new Group();
  group.name = 'ship';
  const skin = textured(environment, hullTextures(R, SHIP_HEIGHT, true, 2048 * detail, 4096 * detail));
  const tiles = textured(environment, tilePatchTextures(), [1 / TILE_PATCH[0], 1 / TILE_PATCH[1]]);
  const steel = textured(environment, steelPatchTextures(), [1 / STEEL_PATCH, 1 / STEEL_PATCH]);

  const profile: [number, number][] = [[R, 0], [R, 18], [R, NOSE_BASE - 1]];
  for (let i = 0; i <= 40; i++) {
    const y = NOSE_BASE + (SHIP_HEIGHT - NOSE_BASE) * (1 - Math.pow(1 - i / 40, 1.8));
    profile.push([Math.max(shipRadiusAt(y), 0.001), y]);
  }
  mesh(group, lathe(profile, SHIP_HEIGHT), skin);

  const inside = paint(environment, { color: 0x3a3a3c, metalness: 0.7, roughness: 0.6, side: BackSide });
  mesh(group, new CylinderGeometry(R - 0.05, R - 0.05, 3.8, 64, 1, true), inside, 0, 1.9, 0);
  mesh(group, new CircleGeometry(R - 0.05, 64).rotateX(Math.PI / 2), materials.black, 0, 3.8, 0);
  mesh(group, new TorusGeometry(R, 0.07, 8, 96).rotateX(Math.PI / 2), materials.steelDark, 0, 0.06, 0);

  const bell = materials.engine.clone();
  bell.side = DoubleSide;
  bell.envNode = environment.node;
  bell.emissive.set(0xff6a22);
  bell.emissiveIntensity = 0;
  for (const nozzle of SHIP_NOZZLES) {
    const length = nozzle.radius * 2.6;
    mesh(group, bellGeometry(nozzle.radius, length), bell, nozzle.x, ENGINE_EXIT_Y, nozzle.z);
    mesh(group, new TorusGeometry(nozzle.radius * 0.62, 0.07, 8, 24).rotateX(Math.PI / 2), materials.steelDark, nozzle.x, ENGINE_EXIT_Y + length * 0.72, nozzle.z);
    cylinder(group, materials.steelDark, nozzle.radius * 0.28, 0.9, nozzle.x, ENGINE_EXIT_Y + length + 0.3, nozzle.z, 12);
  }

  const flaps: { pivot: Group; side: number; aft: boolean }[] = [];
  const flap = (side: number, aft: boolean) => {
    const y0 = aft ? 1.2 : 37;
    const y1 = aft ? 13.5 : 46;
    const dx = shipRadiusAt(y0) - shipRadiusAt(y1);
    const root = add(group, new Group(), side * (shipRadiusAt(y0) - 0.05), y0, aft ? 0 : -0.5);
    root.rotation.z = side * Math.atan2(dx, y1 - y0);
    const pivot = add(root, new Group());
    const length = Math.hypot(dx, y1 - y0);
    const points: [number, number][] = aft
      ? [[0, 0], [3.3, 0.2], [4.1, 1.2], [4.1, 6.4], [3.3, 7.6], [0, length]]
      : [[0, 0], [2.7, 0.1], [3.4, 1], [3.0, 4.2], [2.2, 5.4], [0, length]];
    const shape = new Shape();
    points.forEach(([x, y], i) => (i ? shape.lineTo(x * side, y) : shape.moveTo(x * side, y)));
    const layer = () => new ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
    mesh(pivot, layer(), tiles, 0, 0, 0.04);
    mesh(pivot, layer(), steel, 0, 0, -0.2);
    const hinge = mesh(root, new CylinderGeometry(0.34, 0.34, length * 0.96, 16), steel, side * 0.05, length / 2, 0);
    hinge.scale.z = 1.25;
    for (const end of [0.02, 0.98]) mesh(root, new CylinderGeometry(end > 0.5 ? 0.05 : 0.34, end > 0.5 ? 0.34 : 0.05, 0.7, 16), steel, side * 0.05, length * end + (end > 0.5 ? 0.3 : -0.3), 0);
    flaps.push({ pivot, side, aft });
  };
  for (const side of [-1, 1]) {
    flap(side, true);
    flap(side, false);
  }

  const windows = (angle: number, y: number, width: number, height: number) => {
    const r = shipRadiusAt(y);
    mesh(group, hullPatch(shipRadiusAt, angle, (width + 0.3) / r, y - 0.15, y + height + 0.15, 0.035), materials.steelDark);
    mesh(group, hullPatch(shipRadiusAt, angle, width / r, y, y + height, 0.06), materials.glass);
  };
  for (const a of [-0.62, -0.31, 0, 0.31, 0.62]) windows(a, 41.2, 1.0, 0.95);
  for (const a of [-0.55, -0.18, 0.18, 0.55]) windows(Math.PI + a, 40, 0.9, 1.3);
  for (const a of [-0.75, 0.75]) windows(Math.PI + a, 32.2, 0.8, 0.8);

  const sill = SHIP_DOOR_LOCAL.y;
  const doorArc = SHIP_DOOR_WIDTH / R;
  mesh(group, hullPatch(shipRadiusAt, Math.PI, doorArc + 0.5 / R, sill - 0.25, sill + SHIP_DOOR_HEIGHT + 0.25, 0.025), materials.steelDark);
  mesh(group, hullPatch(shipRadiusAt, Math.PI, doorArc, sill, sill + SHIP_DOOR_HEIGHT, 0.045), materials.warm);
  const door = add(group, new Group());
  mesh(door, hullPatch(shipRadiusAt, Math.PI, doorArc, sill, sill + SHIP_DOOR_HEIGHT, 0.1), steel);
  mesh(door, hullPatch(shipRadiusAt, Math.PI, 0.55 / R, sill + 1.5, sill + 2.05, 0.13), materials.glass);
  mesh(door, hullPatch(shipRadiusAt, Math.PI + 0.12, 0.12 / R, sill + 0.9, sill + 1.25, 0.15), materials.black);

  for (let i = 0; i < 4; i++) {
    const holder = add(group, new Group());
    holder.rotation.y = Math.PI / 4 + (i * Math.PI) / 2;
    mesh(holder, hullPatch(() => R, 0, 1.15 / R, 1.6, 7.4, 0.22), steel);
    for (const y of [1.6, 7.4]) box(holder, materials.steelDark, [1.15, 0.12, 0.3], 0, y, R + 0.08);
  }

  const legs = [0, 1, 2, 3].map((i) => {
    const holder = add(group, new Group());
    holder.rotation.y = Math.PI / 4 + (i * Math.PI) / 2;
    const unit = (radius: number) => new CylinderGeometry(radius, radius, 1, 14);
    return {
      strut: mesh(holder, unit(0.24), materials.steelDark),
      piston: mesh(holder, unit(0.15), steel),
      brace: mesh(holder, unit(0.11), materials.steelDark),
      foot: mesh(holder, new CylinderGeometry(0.55, 0.75, 0.3, 20), materials.gray) as Mesh,
    };
  });

  const hinge = new Vector3(0, 5.6, R + 0.25);
  const anchor = new Vector3(0, 2.2, R);
  const setLegs = (deploy: number) => {
    const length = 4.2 + 2.0 * deploy;
    const angle = 0.02 + 0.46 * deploy;
    const foot = new Vector3(0, hinge.y - Math.cos(angle) * length, hinge.z + Math.sin(angle) * length);
    if (deploy === 1) foot.y = 0.15;
    const middle = hinge.clone().lerp(foot, 0.6);
    for (const leg of legs) {
      stretch(leg.strut, hinge, middle);
      stretch(leg.piston, middle, foot);
      stretch(leg.brace, anchor, middle);
      leg.foot.position.copy(foot);
      leg.foot.visible = leg.brace.visible = deploy > 0.02;
    }
  };
  setLegs(0);

  return {
    group,
    setLegs,
    /** `open` is from 0 to 1. */
    setDoor: (open: number) => {
      door.rotation.y = open * (doorArc + 0.06);
    },
    /** `air` is from 0 to 1. `time` is real seconds. */
    setFlaps: (air: number, time: number) => {
      for (const { pivot, side, aft } of flaps) {
        const wave = Math.sin(time * 1.7 + (aft ? 0 : 2) + side) * 0.6 + Math.sin(time * 3.1 + side * 2) * 0.4;
        pivot.rotation.y = side * (0.04 + 0.1 * wave) * air;
      }
    },
    setEngineGlow: (throttle: number) => {
      bell.emissiveIntensity = throttle * 1.6;
    },
  };
}
