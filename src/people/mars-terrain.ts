import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { float, mx_noise_float, positionLocal, uniform, vec3, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { MOON_PAD_RADIUS } from '../vehicle/layout';
import { Anchored } from './anchored';
import { seeded } from './look';
import { litMaterial } from './materials';
import { rockGeometry } from './moon-rocks';
import { RockField, type Rock } from './rock-field';
import { addFaded, fader, gridMeshes, paintGeometry, SINK, type Ground } from './terrain';
import { TerrainGrid } from './terrain-grid';
import { createTerrain, noise } from './terrain-height';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dunes near the site, and worn hills with flat tops farther away. The height is never below zero. */
export function marsRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const bend = noise(x / 90, z / 90, 41) * 5;
  const ripples = (0.5 + 0.5 * Math.sin((x * 0.8 + z * 0.35) / 9 + bend)) * 0.45 * noise(x / 60, z / 60, 42);
  const dunes = smooth(90, 260, d) * (ripples + noise(x / 130, z / 130, 43) * 2.4);
  const swell = smooth(flat, flat + 900, d) * noise(x / 700, z / 700, 44) * 28;
  const shape = noise(x / 1500, z / 1500, 45) * 0.7 + noise(x / 420, z / 420, 46) * 0.3;
  const mesa = smooth(0.5, 0.66, shape) * (170 + 60 * noise(x / 300, z / 300, 47)) * smooth(1700, 3400, d);
  return dunes + swell + mesa;
}

/** The mean of these colors must agree with `SITE_COLOR` in `src/space/mars.ts`. */
const MARS_COLORS = { sand: new Color(0xa87856), dark: new Color(0x855a42), bright: new Color(0xbd8f69), cliff: new Color(0x8c543a) };

function marsColor(x: number, z: number, height: number, out: Color): Color {
  out.copy(MARS_COLORS.sand).lerp(MARS_COLORS.dark, smooth(0.45, 0.85, noise(x / 85, z / 85, 51)) * 0.75);
  out.lerp(MARS_COLORS.bright, smooth(0.5, 0.9, noise(x / 24, z / 24, 52)) * 0.6);
  const layers = 0.5 + 0.5 * Math.sin(height / 4.5 + noise(x / 200, z / 200, 53) * 3);
  return out.lerp(MARS_COLORS.cliff, smooth(25, 70, height) * (0.35 + 0.5 * layers));
}

/** Groups of rocks. Sizes are half of the width in m, and `radius` is the radius in m of the circle with the rocks. */
const ROCKS = [
  { count: 4200, radius: 260, bias: 0.7, min: 0.03, max: 0.22, detail: 1, seeds: [401, 402] },
  { count: 1500, radius: 800, bias: 0.65, min: 0.12, max: 0.6, detail: 2, seeds: [411, 412, 413] },
  { count: 380, radius: 2000, bias: 0.7, min: 0.5, max: 2.6, detail: 5, seeds: [421, 422, 423] },
] as const;

function marsRocks(height: (x: number, z: number) => number, lowQuality: boolean) {
  const rocks: Rock[] = [];
  const grain = mx_noise_float(positionLocal.mul(6)).mul(0.18).add(mx_noise_float(positionLocal.mul(23)).mul(0.14)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(0.95));
  const up = new Vector3(0, 1, 0);
  const meshes = ROCKS.flatMap(({ count, radius, bias, min, max, detail, seeds }) =>
    seeds.map((seed) => {
      const random = seeded(seed);
      const total = Math.round((count * (lowQuality ? 0.4 : 1)) / seeds.length);
      const dust = MARS_COLORS.sand;
      const geometry = paintGeometry(rockGeometry(seed, lowQuality ? Math.ceil(detail / 2) : detail), (y) => new Color(0x6e4c3b).lerp(dust, smooth(0.35, 0.8, y) * 0.7));
      const mesh = new InstancedMesh(geometry, material, total);
      const matrix = new Matrix4();
      const turn = new Quaternion();
      const tint = new Color();
      for (let n = 0; n < total; n++) {
        const angle = random() * Math.PI * 2;
        const size = min + (max - min) * random() ** 3;
        const clear = MOON_PAD_RADIUS + 4 + size;
        const reach = clear + (radius - clear) * random() ** bias;
        const x = Math.cos(angle) * reach;
        const z = Math.sin(angle) * reach;
        const squash = 0.5 + random() * 0.4;
        const rise = size * squash * (random() * 0.35 - 0.1);
        matrix.compose(new Vector3(x, height(x, z) + rise, z), turn.setFromAxisAngle(up, random() * 7), new Vector3(size, size * squash, size));
        mesh.setMatrixAt(n, matrix);
        mesh.setColorAt(n, tint.setScalar(0.8 + random() * 0.4));
        if (size > 0.06) rocks.push({ x, z, r: size * 0.86, top: rise + size * squash * 0.86 });
      }
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    }),
  );
  return { meshes, field: new RockField(rocks) };
}

/** Builds the visible ground around the Mars site. */
export function buildMarsTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  const terrain = createTerrain(site, radius, marsRelief);
  const grid = new TerrainGrid(terrain, lowQuality ? 224 : 384);
  const group = new Anchored();
  const details = new Group();
  const presence = uniform(1);
  const height = (x: number, z: number) => grid.height(x, z) - SINK;
  const pad = (x: number, z: number) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity);

  const grain = mx_noise_float(positionLocal.mul(4.3)).mul(0.1)
    .add(mx_noise_float(positionLocal.mul(0.4)).mul(0.08))
    .add(mx_noise_float(positionLocal.mul(17)).mul(0.1))
    .add(1);
  const meshes = gridMeshes(grid, (x, z, out) => marsColor(x, z, terrain.relief(x, z), out), (i, j) => grid.heights[i * grid.segments + j]! - SINK, () => true);
  addFaded(group, meshes, presence, () => litMaterial(vec3(vertexColor()).mul(grain), float(0.98)));
  const rocks = marsRocks(height, lowQuality);
  details.add(...rocks.meshes);
  group.add(details);
  return {
    group,
    rocks: rocks.field,
    skin: {
      tint: (x, z, out) => marsColor(x, z, terrain.relief(x, z), out),
      material: (shade) => litMaterial(shade.mul(grain), float(0.98)),
    },
    setViewHeight: fader(details, presence, 4000, 9000),
    ground: (x, z) => Math.max(height(x, z), pad(x, z)),
    soft: (x, z) => pad(x, z) < 0,
  };
}
