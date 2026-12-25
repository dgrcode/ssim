import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { exp, float, mix, mx_noise_float, output, positionLocal, positionView, smoothstep as step, texture, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { EARTH_LANDING_SPOT, MOON_PAD_RADIUS, SHIP_LANDING_OFFSET } from '../vehicle/layout';
import { Anchored } from './anchored';
import { seeded } from './look';
import { litMaterial } from './materials';
import { rockGeometry } from './moon-rocks';
import { RockField, type Rock } from './rock-field';
import { createSlabTile, TILE_WIDTH } from './slab-tile';
import { addFaded, fader, gridMeshes, paintGeometry, SINK, type Ground } from './terrain';
import { TerrainGrid } from './terrain-grid';
import { createTerrain, noise } from './terrain-height';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Flat volcanic plains with low steps of rock, and worn ridges far away. The height is never below zero. */
export function venusRelief(x: number, z: number, flat: number): number {
  const d = Math.hypot(x, z);
  const ledges = smooth(130, 220, d) * smooth(0.55, 0.62, noise(x / 38, z / 38, 61)) * 0.7;
  const swell = smooth(90, 500, d) * noise(x / 240, z / 240, 62) * 4 + smooth(flat, flat + 900, d) * noise(x / 800, z / 800, 63) * 22;
  const ridge = smooth(0.52, 0.8, noise(x / 1400, z / 1400, 64) * 0.75 + noise(x / 330, z / 330, 65) * 0.25) * 210 * smooth(1800, 3800, d);
  return ledges + swell + ridge;
}

/** The mean of these colors must agree with `GROUND_COLOR` in `src/space/venus.ts`. */
const VENUS_COLORS = { basalt: new Color(0x6a625a), dark: new Color(0x4b4540), soil: new Color(0x746050) };
/** The radiance of the haze at the horizon. It agrees with `HORIZON` in `src/space/venus.ts`. */
const VENUS_HAZE = vec3(0.62, 0.29, 0.075);
/** The distance in m at which the haze hides about two thirds of the ground. It agrees with `VISIBILITY` in `src/space/venus.ts`. */
const VISIBILITY = 22000;

function venusColor(x: number, z: number, out: Color): Color {
  out.copy(VENUS_COLORS.basalt).lerp(VENUS_COLORS.dark, smooth(0.4, 0.8, noise(x / 60, z / 60, 71)) * 0.8);
  return out.lerp(VENUS_COLORS.soil, smooth(0.55, 0.85, noise(x / 17, z / 17, 72)) * 0.6);
}

/** The scales at which the grain of the slab tile appears again. They are not whole numbers, so that the repeats do not line up. */
const COARSE = 0.093;
const FINE = 3.95;

/** Plates of flat rock near the site, and broken stones. Sizes are half of the width in m. */
const ROCKS = [
  { count: 2600, radius: 170, bias: 0.75, min: 0.25, max: 1.5, flat: [0.07, 0.16], detail: 4, seeds: [501, 502, 503, 504] },
  { count: 3600, radius: 220, bias: 0.7, min: 0.03, max: 0.2, flat: [0.25, 0.6], detail: 1, seeds: [511, 512] },
  { count: 500, radius: 1500, bias: 0.7, min: 0.6, max: 3.5, flat: [0.15, 0.45], detail: 4, seeds: [521, 522, 523] },
] as const;

/** Rocks smaller than this, in m, have a simpler shape. */
const SMALL_ROCK = 0.6;
const SMALL_DETAIL = 2;

function venusRocks(height: (x: number, z: number) => number, lowQuality: boolean) {
  const rocks: Rock[] = [];
  const grain = mx_noise_float(positionLocal.mul(5)).mul(0.2).add(mx_noise_float(positionLocal.mul(21)).mul(0.14)).add(1);
  const material = litMaterial(vec3(vertexColor()).mul(grain), float(0.95));
  const up = new Vector3(0, 1, 0);
  const meshes = ROCKS.flatMap(({ count, radius, bias, min, max, flat, detail, seeds }) =>
    seeds.map((seed) => {
      const random = seeded(seed);
      const total = Math.round((count * (lowQuality ? 0.4 : 1)) / seeds.length);
      const fine = lowQuality ? Math.ceil(detail / 2) : detail;
      const shape = (triangles: number) => paintGeometry(rockGeometry(seed, triangles), (y) => VENUS_COLORS.dark.clone().lerp(VENUS_COLORS.basalt, smooth(0.1, 0.8, y)));
      const placed: { matrix: Matrix4; shade: number; size: number }[] = [];
      const turn = new Quaternion();
      const tint = new Color();
      for (let n = 0; n < total; n++) {
        const angle = random() * Math.PI * 2;
        const size = min + (max - min) * random() ** 3;
        const clear = MOON_PAD_RADIUS + 3 + size;
        const reach = clear + (radius - clear) * random() ** bias;
        const x = Math.cos(angle) * reach;
        const z = Math.sin(angle) * reach;
        const onSpot = Math.hypot(x - SHIP_LANDING_OFFSET, z) < 13 + size || Math.hypot(x - EARTH_LANDING_SPOT.x, z - EARTH_LANDING_SPOT.z) < 10 + size;
        const squash = flat[0] + random() * (flat[1] - flat[0]);
        const rise = size * squash * (random() * 0.5 - 0.15);
        const depth = size * (0.65 + random() * 0.35);
        const matrix = new Matrix4().compose(new Vector3(x, height(x, z) + rise, z), turn.setFromAxisAngle(up, random() * 7), new Vector3(size, size * squash, depth));
        const shade = 0.75 + random() * 0.45;
        if (!onSpot) placed.push({ matrix, shade, size });
        const top = rise + size * squash * 0.86;
        if (top > 0.25 && !onSpot) rocks.push({ x, z, r: ((size + depth) / 2) * 0.86, top });
      }
      const build = (triangles: number, list: typeof placed) => {
        const mesh = new InstancedMesh(shape(triangles), material, list.length);
        list.forEach(({ matrix, shade }, n) => {
          mesh.setMatrixAt(n, matrix);
          mesh.setColorAt(n, tint.setScalar(shade));
        });
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        return mesh;
      };
      const split = fine > SMALL_DETAIL ? SMALL_ROCK : 0;
      const [small, large] = [placed.filter(({ size }) => size < split), placed.filter(({ size }) => size >= split)];
      return [...(small.length ? [build(SMALL_DETAIL, small)] : []), ...(large.length ? [build(fine, large)] : [])];
    }).flat(),
  );
  return { meshes, field: new RockField(rocks) };
}

/** Builds the visible ground around the Venus site. */
export function buildVenusTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  const terrain = createTerrain(site, radius, venusRelief);
  const grid = new TerrainGrid(terrain, lowQuality ? 224 : 384);
  const group = new Anchored();
  const details = new Group();
  const presence = uniform(1);
  const daylight = uniform(1);
  const height = (x: number, z: number) => grid.height(x, z) - SINK;
  const pad = (x: number, z: number) => (Math.hypot(x, z) < MOON_PAD_RADIUS || Math.hypot(x - SHIP_LANDING_OFFSET, z) < 13 ? 0.1 : -Infinity);

  const tile = texture(createSlabTile());
  const place = positionLocal.xz.div(TILE_WIDTH);
  const slabs = tile.sample(place).toVar();
  const near = step(25, 110, positionView.length()).oneMinus();
  const crack = step(0.02, 0.12, slabs.r).oneMinus().mul(near).mul(0.55);
  const grainAt = (value: Node<'float'>) => value.mul(2).sub(1);
  const grain = grainAt(slabs.g).mul(0.12)
    .add(grainAt(tile.sample(place.mul(COARSE)).g).mul(0.12))
    .add(grainAt(tile.sample(place.mul(FINE)).g).mul(0.1).mul(near))
    .add(1);
  const hidden = exp(positionView.length().div(-VISIBILITY)).oneMinus();

  const meshes = gridMeshes(grid, (x, z, out) => venusColor(x, z, out), (i, j) => grid.heights[i * grid.segments + j]! - SINK, () => true);
  const hazed = (base: Node<'vec3'>) => {
    const material = litMaterial(base, float(0.95));
    material.outputNode = vec4(mix(output.rgb, VENUS_HAZE.mul(daylight), hidden), output.a);
    return material;
  };
  addFaded(group, meshes, presence, () => hazed(vec3(vertexColor()).mul(grain).mul(crack.oneMinus())));
  /** Loose grit is only near the cracks between the slabs. */
  const grit = step(0.05, 0.45, slabs.r).oneMinus().mul(0.75).add(0.25);
  const rocks = venusRocks(height, lowQuality);
  details.add(...rocks.meshes);
  group.add(details);
  return {
    group,
    rocks: rocks.field,
    skin: {
      tint: (x, z, out) => venusColor(x, z, out),
      material: (shade) => hazed(shade.mul(grain).mul(crack.oneMinus())),
      grip: grit,
    },
    setViewHeight: fader(details, presence, 4000, 9000),
    setSunHeight: (sine) => {
      daylight.value = 0.035 + 0.965 * smooth(-0.2, 0.45, sine);
    },
    ground: (x, z) => Math.max(height(x, z), pad(x, z)),
    soft: (x, z) => pad(x, z) < 0,
  };
}
