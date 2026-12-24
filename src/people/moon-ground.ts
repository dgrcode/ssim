import { BufferAttribute, BufferGeometry, DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, Vector2, Vector3, type PixelFormat } from 'three';
import { MeshLambertNodeMaterial, type Node } from 'three/webgpu';
import {
  cameraPosition, clamp, float, Fn, If, interleavedGradientNoise, ivec2, max, mix, normalize, positionGeometry, positionLocal, positionWorld,
  screenCoordinate, smoothstep, texture, textureLoad, transformNormalToView, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { farWeight, mapUv, nearHeightAt, ON_TERRAIN, terrainShade } from '../core/terrainShade';
import { lampLight } from '../core/lamps';
import { lighting } from './materials';
import { FINE_STEP, MICRO_WIDTH, MOON_EXTENT, SMOOTH_RADIUS, type Layer, type MoonField } from './moon-field';
import type { LightMaps } from './moon-light.worker';
import type { SunDirection } from './moon-horizon';

const SINK = 0.03;
/** Cells along one side of each level of the mesh. */
const CELLS = 128;
const LEVELS = 11;
/** The fine tile appears a second time at this scale, for the grain of the dust. */
const GRAIN = 11.31;
const GRAIN_TURN = 0.61;
/** The light in the shadows, from the lit hills and the Earth, relative to `lighting.fill`. */
const SHADOW_LIGHT = 3.5;
/** The sun moves this far in rad before the shadows change. */
const SUN_STEP = 0.0015;

function halfTexture(data: Uint16Array<ArrayBuffer>, size: number, format: PixelFormat, repeat = false) {
  const map = new DataTexture(data, size, size, format, HalfFloatType);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  if (repeat) map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function heightTexture(heights: Float32Array<ArrayBuffer>, size: number) {
  const map = new DataTexture(heights, size, size, RedFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}

/** Slope to the east, slope to the south, and a third value of each texel. */
function slopeTexture(heights: Float32Array, size: number, cell: number, third: Float32Array, repeat: boolean) {
  const data = new Uint16Array(size * size * 4);
  const one = DataUtils.toHalfFloat(1);
  const index = repeat ? (v: number) => (v + size) % size : (v: number) => Math.min(size - 1, Math.max(0, v));
  for (let j = 0; j < size; j++) {
    const up = index(j - 1) * size;
    const down = index(j + 1) * size;
    for (let i = 0; i < size; i++) {
      const n = j * size + i;
      data[n * 4] = DataUtils.toHalfFloat((heights[j * size + index(i + 1)]! - heights[j * size + index(i - 1)]!) / (2 * cell));
      data[n * 4 + 1] = DataUtils.toHalfFloat((heights[down + i]! - heights[up + i]!) / (2 * cell));
      data[n * 4 + 2] = DataUtils.toHalfFloat(third[n]!);
      data[n * 4 + 3] = one;
    }
  }
  return halfTexture(data, size, RGBAFormat, repeat);
}

const layerTexture = ({ heights, size, cell, albedo }: Layer) => slopeTexture(heights, size, cell, albedo, false);

/** Square rings of cells around the player. Each level has cells of twice the size. A vertex has its cell numbers and the cell size. */
function ringGeometry() {
  const vertices: number[] = [];
  const index: number[] = [];
  const half = CELLS / 2;
  const hole = CELLS / 4 - 1;
  for (let level = 0; level < LEVELS; level++) {
    const first = vertices.length / 3;
    const step = FINE_STEP * 2 ** level;
    for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) vertices.push(i, j, step);
    for (let j = -half; j < half; j++) {
      for (let i = -half; i < half; i++) {
        if (level > 0 && i >= -hole && i < hole && j >= -hole && j < hole) continue;
        const a = first + (j + half) * (CELLS + 1) + i + half;
        index.push(a, a + CELLS + 1, a + 1, a + 1, a + CELLS + 1, a + CELLS + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * The brightness of Moon dust relative to a matte surface. Dust is as bright at a flat angle as from above,
 * and it is brighter when the Sun is behind the viewer. See `src/space/moon.ts` for the same rule on the planet.
 */
export function dustLight(normal: Node<'vec3'>): Node<'float'> {
  const toEye = normalize(cameraPosition.sub(positionWorld));
  const toSun = terrainShade.sun;
  const incoming = max(normal.dot(toSun), 0);
  const outgoing = max(normal.dot(toEye), 0.05);
  const behind = toEye.dot(toSun).clamp(-1, 1).acos().div(-0.22).exp();
  return mix(float(1), float(2).div(incoming.add(outgoing)), 0.6).clamp(0.4, 2.6).mul(behind.mul(0.45).add(0.92));
}

/**
 * The light on the ground that does not come from the Sun: the light of the Earth and the lamps.
 * The position and the unit normal are in the site frame.
 */
export function nightLight(point: Node<'vec3'>, normal: Node<'vec3'>): Node<'float'> {
  const fromEarth = max(normal.dot(terrainShade.earth), 0).mul(0.9).add(0.2);
  return lighting.fill.mul(SHADOW_LIGHT).mul(fromEarth).add(lampLight(point, normal));
}

/** `outer` is 1 where the ground meets the planet surface, which has a different tint. */
export const dustColor = (albedo: Node<'float'>, outer: Node<'float'> = float(0)): Node<'vec3'> => mix(vec3(1.02, 1, 0.96), vec3(1.06, 1, 1.03), outer).mul(albedo);

/** The visible ground of the Moon site, with the shadows of hills, craters, and dust. */
export class MoonGround {
  readonly mesh: Mesh;
  private center = uniform(new Vector2());
  private sun = uniform(new Vector3(0, 1, 0));
  private asked = new Vector3();
  private waiting = false;
  private lit = false;

  constructor(readonly field: MoonField, presence: Node<'float'>, private worker: Worker) {
    const { near, far, micro, microSize } = field;
    const farHeight = heightTexture(far.heights, far.size);
    const microHeight = heightTexture(micro, microSize);
    const nearSlope = texture(layerTexture(near));
    const farSlope = texture(layerTexture(far));
    const fine = texture(slopeTexture(micro, microSize, MICRO_WIDTH / microSize, micro, true));
    const farWidth = far.size * far.cell;
    terrainShade.nearHeight.value = heightTexture(near.heights, near.size);
    terrainShade.nearSize.value = near.size;
    terrainShade.nearWidth.value = near.size * near.cell;
    terrainShade.farWidth.value = farWidth;

    const farHeightAt = (p: Node<'vec2'>) => {
      const at = clamp(p.div(far.cell).add(far.size / 2), 0, far.size - 1.001).toVar();
      const base = at.floor().toVar();
      const part = at.sub(base);
      const load = (x: number, y: number) => textureLoad(farHeight, ivec2(base.add(vec2(x, y)))).r;
      return mix(mix(load(0, 0), load(1, 0), part.x), mix(load(0, 1), load(1, 1), part.x), part.y);
    };
    const microShare = (p: Node<'vec2'>) => smoothstep(SMOOTH_RADIUS, SMOOTH_RADIUS + 14, p.length());

    const material = new MeshLambertNodeMaterial();
    material.transparent = true;
    material.userData[ON_TERRAIN] = true;

    material.positionNode = Fn(() => {
      const cell = positionGeometry.xy;
      const step = positionGeometry.z;
      const middle = this.center.div(step.mul(2)).add(0.5).floor().mul(step.mul(2));
      const start = middle.add(cell.mul(step)).toVar();
      const away = start.sub(this.center).abs().div(step.mul(CELLS / 2));
      const morph = smoothstep(0.55, 0.84, max(away.x, away.y));
      const odd = cell.mul(0.5).fract().mul(2);
      const p = start.sub(odd.mul(step).mul(morph)).toVar();
      const height = mix(nearHeightAt(p), farHeightAt(p), farWeight(p));
      const texel = p.mul(microSize / MICRO_WIDTH).add(microSize / 2 + 0.5).floor().mod(microSize);
      const small = textureLoad(microHeight, ivec2(texel)).r.mul(microShare(p)).mul(smoothstep(30, 14, start.distance(this.center)));
      return vec3(p.x, height.add(small).sub(SINK).sub(p.dot(p).div(2 * field.radius)), p.y);
    })();

    const site = positionLocal;
    const p = site.xz;
    const distance = positionWorld.distance(cameraPosition);
    const tile = p.div(MICRO_WIDTH).add(0.5 + 0.5 / microSize);
    const c = Math.cos(GRAIN_TURN);
    const s = Math.sin(GRAIN_TURN);
    const turned = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const surface = mix(nearSlope.sample(mapUv(p, terrainShade.nearWidth, terrainShade.nearSize)), farSlope.sample(mapUv(p, float(farWidth), float(far.size))), farWeight(p)).toVar();
    const small = fine.sample(tile).mul(microShare(p)).toVar();
    const grain = fine.sample(turned.mul(GRAIN / MICRO_WIDTH)).mul(smoothstep(55, 12, distance)).toVar();
    const grainSlope = vec2(grain.x.mul(c).add(grain.y.mul(s)), grain.y.mul(c).sub(grain.x.mul(s)));
    const slope = surface.xy.add(small.xy).add(grainSlope.mul(1.1));
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();
    material.normalNode = transformNormalToView(normal);

    const smallShadow = Fn(() => {
      const lit = float(1).toVar();
      If(distance.lessThan(70), () => {
        const flat = max(this.sun.xz.length(), 1e-4);
        const heading = this.sun.xz.div(flat).toVar();
        const rise = max(this.sun.y, 0.004).div(flat).sub(surface.xy.dot(heading)).toVar();
        const level = max(distance.mul(0.0015 * (microSize / MICRO_WIDTH)).log2(), 0).toVar();
        const height = (at: Node<'vec2'>) => {
          const round = vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c)));
          return fine.sample(at.div(MICRO_WIDTH).add(0.5 + 0.5 / microSize)).level(level).z
            .add(fine.sample(round.mul(GRAIN / MICRO_WIDTH)).level(level.add(Math.log2(GRAIN))).z.mul(0.8 / GRAIN));
        };
        const start = height(p).toVar();
        const jitter = interleavedGradientNoise(screenCoordinate.xy).mul(0.35).add(0.82).toVar();
        for (let i = 0; i < 11; i++) {
          const reach = jitter.mul(0.016 * 1.52 ** i);
          const over = height(p.add(heading.mul(reach))).sub(start).sub(reach.mul(rise));
          lit.assign(lit.min(smoothstep(reach.mul(0.012).add(0.003), 0, over)));
        }
      });
      return mix(1, lit, smoothstep(70, 35, distance).mul(microShare(p)));
    })();

    const worldNormal = normalize((terrainShade.toSite.transpose().mul(vec4(normal, 0)) as unknown as Node<'vec4'>).xyz);
    const color = dustColor(surface.z.mul(small.z.mul(0.9).add(grain.z.mul(1.6)).add(1).clamp(0.75, 1.2)), smoothstep(900, 5500, p.length()));
    material.colorNode = vec4(color.mul(dustLight(worldNormal)), 1);
    material.receivedShadowNode = ((shadow: Node<'float'>) => shadow.mul(smallShadow)) as never;
    material.emissiveNode = color.mul(nightLight(site, normal));
    const edge = p.length().div(MOON_EXTENT);
    material.opacityNode = presence.mul(smoothstep(0.985, 0.68, edge));

    this.mesh = new Mesh(ringGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = -2;
    worker.onmessage = ({ data }: MessageEvent<LightMaps>) => this.setLight(data);
  }

  private setLight(maps: LightMaps) {
    const { nearLight, farLight } = terrainShade;
    const old = [nearLight.value, farLight.value];
    nearLight.value = halfTexture(maps.near, this.field.near.size, RGFormat);
    farLight.value = halfTexture(maps.far, this.field.far.size, RGFormat);
    if (this.lit) for (const map of old) map.dispose();
    this.lit = true;
    this.waiting = false;
  }

  /** `x` and `z` are the center of the detail in the site frame. `sun` is the direction to the Sun in the site frame. */
  update(x: number, z: number, sun: SunDirection) {
    this.center.value.set(x, z);
    this.sun.value.set(sun.x, sun.y, sun.z);
    if (this.waiting || this.asked.distanceTo(this.sun.value) < SUN_STEP) return;
    this.waiting = true;
    this.asked.copy(this.sun.value);
    this.worker.postMessage({ x: sun.x, y: sun.y, z: sun.z });
  }

  /** `presence` is from 0 to 1. The shadows of the hills fade with the ground. */
  setPresence(presence: number) {
    terrainShade.weight.value = this.lit ? presence : 0;
  }

  ground(x: number, z: number): number {
    return this.field.height(x, z) - SINK;
  }
}

