/** The model of the booster. */
import { CircleGeometry, CylinderGeometry, DoubleSide, BackSide, Group, InstancedMesh, Matrix4, Mesh, SphereGeometry, TorusGeometry } from 'three';
import { atan, float, materialColor, materialMetalness, materialRoughness, mix, mx_noise_float, positionLocal, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { BOOSTER_HEIGHT } from '../core/sites';
import { HULL_RADIUS as R } from './logic';
import { add, box, Beams, lathe, mergeByMaterial, mesh } from './geometry';
import { paint, textured, type Environment, type Materials } from './materials';
import { bellGeometry, ENGINE_EXIT_Y, type Nozzle } from './ship';
import { hullTextures, steelPatchTextures, STEEL_PATCH } from './textures';

export const BOOSTER_NOZZLES: readonly Nozzle[] = ([[3, 0.82, 0], [10, 2.3, 0.3], [20, 3.85, 0]] as const).flatMap(([count, ring, phase]) =>
  Array.from({ length: count }, (_, i) => {
    const a = phase + (i * 2 * Math.PI) / count;
    return { x: Math.sin(a) * ring, z: Math.cos(a) * ring, radius: 0.56 };
  }),
);

const RING_BASE = BOOSTER_HEIGHT - 2.8;

export function createBooster(environment: Environment, materials: Materials, detail: number) {
  const group = new Group();
  const skin = textured(environment, hullTextures(R, RING_BASE, false, 1024 * detail, 4096 * detail));
  const steel = textured(environment, steelPatchTextures(), [1 / STEEL_PATCH, 1 / STEEL_PATCH]);
  const frosted = skin.clone();
  frosted.envNode = environment.node;
  const frost = uniform(0);
  const around = atan(positionLocal.x, positionLocal.z);
  const ring = vec2(around.cos(), around.sin()).mul(R);
  const streaks = mx_noise_float(vec3(ring.x.mul(2.4), positionLocal.y.mul(0.07), ring.y.mul(2.4)))
    .add(mx_noise_float(vec3(ring.x.mul(0.6), positionLocal.y.mul(0.2), ring.y.mul(0.6))).mul(0.5));
  const cover = smoothstep(-1.1, -0.45, streaks).mul(frost);
  const ice = vec3(0.74, 0.76, 0.78).add(mx_noise_float(vec3(ring.x.mul(4), positionLocal.y.mul(0.12), ring.y.mul(4))).mul(0.1)).add(mx_noise_float(vec3(ring.x.mul(3), positionLocal.y.mul(0.05), ring.y.mul(3))).mul(0.09));
  frosted.colorNode = mix(materialColor, ice, cover);
  frosted.roughnessNode = mix(materialRoughness, float(0.72), cover);
  frosted.metalnessNode = mix(materialMetalness, float(0.03), cover);
  mesh(group, lathe([[R, 0], [R, 30], [R, RING_BASE]], RING_BASE), frosted);

  const inside = paint(environment, { color: 0x333336, metalness: 0.7, roughness: 0.6, side: BackSide });
  mesh(group, new CylinderGeometry(R - 0.05, R - 0.05, 2.6, 64, 1, true), inside, 0, 1.3, 0);
  mesh(group, new CircleGeometry(R - 0.05, 64).rotateX(Math.PI / 2), materials.black, 0, 2.6, 0);
  mesh(group, new TorusGeometry(R, 0.09, 8, 96).rotateX(Math.PI / 2), materials.steelDark, 0, 0.08, 0);

  const bell = materials.engine.clone();
  bell.side = DoubleSide;
  bell.envNode = environment.node;
  bell.emissive.set(0xff6a22);
  bell.emissiveIntensity = 0;
  const engines = new InstancedMesh(bellGeometry(0.56, 1.9), bell, BOOSTER_NOZZLES.length);
  BOOSTER_NOZZLES.forEach((n, i) => engines.setMatrixAt(i, new Matrix4().makeTranslation(n.x, ENGINE_EXIT_Y, n.z)));
  engines.computeBoundingSphere();
  group.add(engines);

  mesh(group, new SphereGeometry(R - 0.25, 64, 16, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1), materials.steelDark, 0, RING_BASE - 0.1, 0);
  const vents = new Beams();
  const count = 28;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const b = a + 0.09;
    vents.add([Math.sin(a) * (R - 0.1), RING_BASE, Math.cos(a) * (R - 0.1)], [Math.sin(b) * (R - 0.1), BOOSTER_HEIGHT - 0.3, Math.cos(b) * (R - 0.1)], 0.38);
  }
  vents.build(group, materials.steelDark);
  for (const [y, h] of [[RING_BASE + 0.2, 0.5], [BOOSTER_HEIGHT - 0.25, 0.5]] as const) {
    mesh(group, new CylinderGeometry(R + 0.02, R + 0.02, h, 96, 1, true), steel, 0, y, 0);
  }

  const fin = new Beams();
  const width = 3.6;
  const depth = 2.9;
  const z0 = R + 0.35;
  const corner = (x: number, z: number) => [x, 0, z0 + z] as const;
  for (const [a, b] of [[corner(-width / 2, 0), corner(width / 2, 0)], [corner(-width / 2, depth), corner(width / 2, depth)], [corner(-width / 2, 0), corner(-width / 2, depth)], [corner(width / 2, 0), corner(width / 2, depth)]] as const) fin.add(a, b, 0.2);
  for (const sign of [-1, 1]) {
    for (let c = -width / 2 - depth; c < width / 2 + depth; c += 0.62) {
      const from = Math.max(0, sign > 0 ? -width / 2 - c : c - width / 2);
      const to = Math.min(depth, sign > 0 ? width / 2 - c : c + width / 2);
      if (to - from > 0.1) fin.add(corner(c + sign * from, from), corner(c + sign * to, to), 0.07);
    }
  }
  const finMesh = fin.build(new Group(), materials.steelDark);
  for (let i = 0; i < 4; i++) {
    const holder = add(group, new Group(), 0, BOOSTER_HEIGHT - 6.5, 0);
    holder.rotation.y = Math.PI / 4 + (i * Math.PI) / 2;
    for (const y of [-0.22, 0.22]) {
      const copy = finMesh.clone();
      copy.position.y = y;
      holder.add(copy);
    }
    box(holder, materials.steelDark, [1.6, 1.3, 0.55], 0, 0, R + 0.15);
  }

  const chine = [
    [new CylinderGeometry(0.95, 0.95, 18, 3, 1, true), 11.5],
    [new CylinderGeometry(0.02, 0.95, 2.6, 3, 1, true), 21.8],
    [new CylinderGeometry(0.95, 0.02, 1.6, 3, 1, true), 1.7],
  ] as const;
  for (let i = 0; i < 4; i++) {
    const holder = add(group, new Group());
    holder.rotation.y = (i * Math.PI) / 2;
    for (const [geometry, y] of chine) mesh(holder, geometry, materials.steelDark, 0, y, R - 0.1);
  }
  for (const side of [-1, 1]) box(group, materials.steelDark, [0.35, RING_BASE - 24, 0.3], side * 0.9, 22 + (RING_BASE - 24) / 2, -R - 0.05);

  mergeByMaterial(group);

  return {
    group,
    /** `amount` is from 0 to 1. */
    setFrost: (amount: number) => {
      frost.value = amount;
    },
    /** Gives a copy of the booster bare steel. */
    removeFrost: (copy: Group) => {
      copy.traverse((o) => {
        if (o instanceof Mesh && o.material === frosted) o.material = skin;
      });
    },
    setEngineGlow: (throttle: number) => {
      bell.emissiveIntensity = throttle * 1.6;
    },
  };
}
