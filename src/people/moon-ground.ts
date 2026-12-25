import { BufferAttribute, BufferGeometry, DataTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, Vector2, Vector3, type PixelFormat } from 'three';
import { MeshLambertNodeMaterial, type Node } from 'three/webgpu';
import {
  cameraPosition, clamp, float, Fn, If, interleavedGradientNoise, ivec2, max, mix, normalize, positionGeometry, positionLocal, positionWorld,
  screenCoordinate, smoothstep, texture, textureLoad, transformNormalToView, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { farWeight, mapUv, nearHeightAt, ON_TERRAIN, terrainShade } from '../core/terrainShade';
import { lampLight } from '../core/lamps';
import { lighting } from './materials';
import { FINE_STEP, MICRO_WIDTH, MOON_EXTENT, SMOOTH_RADIUS, type Layer, type MoonField } from './moon-field';
import type { MoonAnswer, MoonStart, MoonTask, SlopedLayer } from './moon-light.worker';
import type { SunDirection } from './moon-horizon';
import { slopeData } from './moon-slope';
import { GROUND_STEP, nextCenter, type Place } from './terrain-height';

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
/** The far layer moves in steps of this length in m. */
const FAR_STEP = GROUND_STEP * 4;
/** The vertices of the mesh are at multiples of this length in m, or of a part of it. */
const VERTEX_PERIOD = FINE_STEP * 2 ** LEVELS;

/** The distance in m from the center at which the ground of the near layer is no longer correct for the player. */
const LOST = 800;

/** A height layer with its textures. */
interface View {
  layer: Layer;
  height: DataTexture;
  slope: DataTexture;
}

interface Sheet {
  near: View;
  far: View;
}

const viewOf = ({ layer, slope }: SlopedLayer): View => ({ layer, height: heightTexture(layer.heights, layer.size), slope: halfTexture(slope, layer.size, RGBAFormat) });
const samePlace = (a: Place, b: Place) => a.x === b.x && a.z === b.z;

const wrap = (v: number, period: number) => ((v % period) + period) % period;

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
 * The position and the unit normal are in the frame of the ground. See `terrainShade.toSite`.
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
  /** The center of the detail. This and all positions in the shader are relative to the center of the ground. */
  private detail = uniform(new Vector2());
  /** The middle of the visible ground. */
  private focus = uniform(new Vector2());
  /** The position of the ground center on the map of the site. */
  private origin = uniform(new Vector2());
  /** The part of `origin` that moves the vertices, so that they stay at the same places of the map. */
  private align = uniform(new Vector2());
  /** The part of `origin` that moves the grain of the dust, in texture coordinates. */
  private grainShift = uniform(new Vector2());
  private sun = uniform(new Vector3(0, 1, 0));
  private asked = new Vector3();
  private waiting = false;
  private lit = false;
  /** The ground at the site. It stays in the memory, because the player can go back to the ship at once. */
  private readonly home: Sheet;
  private sheet: Sheet;
  /** The centers of the last task for the worker. */
  private wanted: { near: Place; far: Place } = { near: { x: 0, z: 0 }, far: { x: 0, z: 0 } };
  /** True when the next answer of the worker is not useful, because the player went back to the ship. */
  private stale = false;
  /** False while the shadows are for a different center. */
  private shaded = true;
  private farHeight: ReturnType<typeof textureLoad>;
  private nearSlope: ReturnType<typeof texture>;
  private farSlope: ReturnType<typeof texture>;
  /** An answer of the worker, with the textures that must go to the GPU before the picture can use them. */
  private arrival: { sheet: Sheet; light: { near: DataTexture; far: DataTexture }; waiting: DataTexture[] } | null = null;

  constructor(readonly field: MoonField, start: MoonStart, presence: Node<'float'>, private worker: Worker) {
    const { near, far, micro, microSize } = field;
    this.home = this.sheet = { near: viewOf({ layer: near, slope: start.nearSlope }), far: viewOf({ layer: far, slope: start.farSlope }) };
    const microHeight = heightTexture(micro, microSize);
    const farHeight = (this.farHeight = textureLoad(this.home.far.height));
    const nearSlope = (this.nearSlope = texture(this.home.near.slope));
    const farSlope = (this.farSlope = texture(this.home.far.slope));
    const fine = texture(halfTexture(slopeData(micro, microSize, MICRO_WIDTH / microSize, micro, true), microSize, RGBAFormat, true));
    const farWidth = far.size * far.cell;
    terrainShade.nearHeight.value = this.home.near.height;
    terrainShade.nearSize.value = near.size;
    terrainShade.nearWidth.value = near.size * near.cell;
    terrainShade.farWidth.value = farWidth;
    const inFar = (p: Node<'vec2'>) => p.add(terrainShade.farShift);
    /** The hills far from the player go down to the mean radius, so that the edge of the ground meets the planet. */
    const lowered = (p: Node<'vec2'>) => smoothstep(0.35, 0.96, p.sub(this.focus).length().div(MOON_EXTENT)).oneMinus();

    const farHeightAt = (p: Node<'vec2'>) => {
      const at = clamp(inFar(p).div(far.cell).add(far.size / 2), 0, far.size - 1.001).toVar();
      const base = at.floor().toVar();
      const part = at.sub(base);
      const load = (x: number, y: number) => farHeight.load(ivec2(base.add(vec2(x, y)))).r;
      return mix(mix(load(0, 0), load(1, 0), part.x), mix(load(0, 1), load(1, 1), part.x), part.y);
    };
    const microShare = (p: Node<'vec2'>) => smoothstep(SMOOTH_RADIUS, SMOOTH_RADIUS + 14, p.add(this.origin).length());

    const material = new MeshLambertNodeMaterial();
    material.transparent = true;
    material.userData[ON_TERRAIN] = true;

    material.positionNode = Fn(() => {
      const cell = positionGeometry.xy;
      const step = positionGeometry.z;
      const middle = this.detail.add(this.align).div(step.mul(2)).add(0.5).floor().mul(step.mul(2)).sub(this.align);
      const start = middle.add(cell.mul(step)).toVar();
      const away = start.sub(this.detail).abs().div(step.mul(CELLS / 2));
      const morph = smoothstep(0.55, 0.84, max(away.x, away.y));
      const odd = cell.mul(0.5).fract().mul(2);
      const p = start.sub(odd.mul(step).mul(morph)).toVar();
      const height = mix(nearHeightAt(p), farHeightAt(p), farWeight(p)).mul(lowered(p));
      const texel = p.mul(microSize / MICRO_WIDTH).add(microSize / 2 + 0.5).floor().mod(microSize);
      const small = textureLoad(microHeight, ivec2(texel)).r.mul(microShare(p)).mul(smoothstep(30, 14, start.distance(this.detail)));
      return vec3(p.x, height.add(small).sub(SINK).sub(p.dot(p).div(2 * field.radius)), p.y);
    })();

    const site = positionLocal;
    const p = site.xz;
    const distance = positionWorld.distance(cameraPosition);
    const tile = p.div(MICRO_WIDTH).add(0.5 + 0.5 / microSize);
    const c = Math.cos(GRAIN_TURN);
    const s = Math.sin(GRAIN_TURN);
    const turned = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const surface = mix(nearSlope.sample(mapUv(p, terrainShade.nearWidth, terrainShade.nearSize)), farSlope.sample(mapUv(inFar(p), float(farWidth), float(far.size))), farWeight(p)).toVar();
    const small = fine.sample(tile).mul(microShare(p)).toVar();
    const grain = fine.sample(turned.mul(GRAIN / MICRO_WIDTH).add(this.grainShift)).mul(smoothstep(55, 12, distance)).toVar();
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
            .add(fine.sample(round.mul(GRAIN / MICRO_WIDTH).add(this.grainShift)).level(level.add(Math.log2(GRAIN))).z.mul(0.8 / GRAIN));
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
    const color = dustColor(surface.z.mul(small.z.mul(0.9).add(grain.z.mul(1.6)).add(1).clamp(0.75, 1.2)), smoothstep(900, 5500, p.add(this.origin).length()));
    material.colorNode = vec4(color.mul(dustLight(worldNormal)), 1);
    material.receivedShadowNode = ((shadow: Node<'float'>) => shadow.mul(smallShadow)) as never;
    material.emissiveNode = color.mul(nightLight(site, normal));
    const edge = p.sub(this.focus).length().div(MOON_EXTENT);
    material.opacityNode = presence.mul(smoothstep(0.985, 0.68, edge));

    this.mesh = new Mesh(ringGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = -2;
    worker.onmessage = ({ data }: MessageEvent<MoonAnswer>) => this.receive(data);
  }

  private receive({ light, near, far }: MoonAnswer) {
    if (this.stale) {
      this.stale = this.waiting = false;
      return;
    }
    const { home, sheet, wanted } = this;
    const view = (part: 'near' | 'far', sent?: SlopedLayer) => (sent ? viewOf(sent) : samePlace(wanted[part], sheet[part].layer.center) ? sheet[part] : home[part]);
    const next: Sheet = { near: view('near', near), far: view('far', far) };
    const maps = { near: halfTexture(light.near, this.field.near.size, RGFormat), far: halfTexture(light.far, this.field.far.size, RGFormat) };
    this.arrival = { sheet: next, light: maps, waiting: [maps.near, maps.far, ...(near ? [next.near.height, next.near.slope] : []), ...(far ? [next.far.height, next.far.slope] : [])] };
  }

  /** Uses the last answer of the worker after all of its textures are on the GPU. One texture goes there in each frame. It returns true when the center changes. */
  private arrive(upload: (map: DataTexture) => void): boolean {
    const { arrival } = this;
    if (!arrival) return false;
    const map = this.lit ? arrival.waiting.shift() : undefined;
    if (map) {
      upload(map);
      return false;
    }
    const { nearLight, farLight } = terrainShade;
    const old = [nearLight.value, farLight.value];
    nearLight.value = arrival.light.near;
    farLight.value = arrival.light.far;
    if (this.lit) for (const light of old) light.dispose();
    this.lit = this.shaded = true;
    this.waiting = false;
    this.arrival = null;
    return this.show(arrival.sheet);
  }

  /** Returns true when the center changes. */
  private show(sheet: Sheet): boolean {
    const old = this.sheet;
    if (sheet.near === old.near && sheet.far === old.far) return false;
    this.sheet = sheet;
    const { near, far } = sheet;
    terrainShade.nearHeight.value = near.height;
    this.farHeight.value = far.height;
    this.nearSlope.value = near.slope;
    this.farSlope.value = far.slope;
    this.field.near = near.layer;
    this.field.far = far.layer;
    const { x, z } = near.layer.center;
    terrainShade.farShift.value.set(x - far.layer.center.x, z - far.layer.center.z);
    this.origin.value.set(x, z);
    this.align.value.set(wrap(x, VERTEX_PERIOD), wrap(z, VERTEX_PERIOD));
    const c = Math.cos(GRAIN_TURN);
    const s = Math.sin(GRAIN_TURN);
    this.grainShift.value.set(wrap(((x * c - z * s) * GRAIN) / MICRO_WIDTH, 1), wrap(((x * s + z * c) * GRAIN) / MICRO_WIDTH, 1));
    for (const part of ['near', 'far'] as const) {
      if (old[part] === sheet[part] || old[part] === this.home[part]) continue;
      old[part].height.dispose();
      old[part].slope.dispose();
    }
    return true;
  }

  get center(): Place {
    return this.sheet.near.layer.center;
  }

  /** Keeps the ground around the player. It returns true when the ground has a new center. */
  follow(player: Place, upload: (map: DataTexture) => void): boolean {
    const changed = this.arrive(upload);
    const { center, home } = this;
    const next = nextCenter(center, player.x, player.z);
    if (samePlace(next, center) || !this.lit) return changed;
    if (samePlace(next, home.near.layer.center) && Math.hypot(player.x - center.x, player.z - center.z) > LOST) {
      this.stale = this.waiting && !this.arrival;
      this.waiting = this.stale;
      this.arrival = null;
      this.shaded = false;
      this.asked.set(0, 0, 0);
      return this.show(home);
    }
    if (!this.waiting) this.ask(next, nextCenter(this.sheet.far.layer.center, player.x, player.z, FAR_STEP));
    return changed;
  }

  private ask(near: Place, far: Place) {
    const { home, sheet } = this;
    const missing = (part: 'near' | 'far', place: Place) => !samePlace(place, sheet[part].layer.center) && !samePlace(place, home[part].layer.center);
    this.waiting = true;
    this.wanted = { near, far };
    this.asked.copy(this.sun.value);
    const { x, y, z } = this.sun.value;
    this.worker.postMessage({ sun: { x, y, z }, near, far, send: { near: missing('near', near), far: missing('far', far) } } satisfies MoonTask);
  }

  /** `detail` is the point with the finest mesh, and `middle` is the middle of the visible ground, on the map of the site. `sun` is the direction to the Sun in the frame of the ground. */
  update(detail: Place, middle: Place, sun: SunDirection) {
    const { center } = this;
    this.detail.value.set(detail.x - center.x, detail.z - center.z);
    this.focus.value.set(middle.x - center.x, middle.z - center.z);
    this.sun.value.set(sun.x, sun.y, sun.z);
    if (!this.waiting && this.asked.distanceTo(this.sun.value) >= SUN_STEP) this.ask(center, this.sheet.far.layer.center);
  }

  /** `presence` is from 0 to 1. The shadows of the hills fade with the ground. */
  setPresence(presence: number) {
    terrainShade.weight.value = this.lit && this.shaded ? presence : 0;
  }

  ground(x: number, z: number): number {
    return this.field.height(x, z) - SINK;
  }
}

