import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion,
  CanvasTexture, Vector3, type Texture,
} from 'three';
import { MeshLambertNodeMaterial, type MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { terrainShade } from '../core/terrainShade';
import type { MoonField } from './moon-field';
import { moonRocks } from './moon-rocks';
import type { RockField } from './rock-field';
import type { Soil } from './soils';
import { dustColor, dustLight, MoonGround, nightLight } from './moon-ground';
import { attribute, cameraPosition, cameraViewMatrix, float, mix, modelWorldMatrixInverse, mx_noise_float, normalView, normalViewGeometry, normalWorld, positionLocal, positionView, positionViewDirection, positionWorld, smoothstep, texture, time, transformDirection, transformNormalToView, uniform, uv, varyingProperty, vec3, vec4, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { Anchored } from './anchored';
import { litMaterial } from './materials';
import { seeded } from './look';
import { createTerrain, noise, coastline, SEA_LEVEL, type Terrain } from './terrain-height';
import { TerrainGrid } from './terrain-grid';
import { EARTH_LANDING_SPOT, MOON_PAD_RADIUS, SHIP_LANDING_SPOT } from '../vehicle/layout';

/** The flat ground is this far below the mean radius, so that pad structures at ground level stay above it. */
export const SINK = 0.03;
const FADE_START = 0.68;
const UP = new Vector3(0, 1, 0);
/** The height of the pad surfaces that the vehicle module draws, or -Infinity away from a pad. */
function padHeight(moon: boolean, x: number, z: number): number {
  if (moon) return Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity;
  if ([EARTH_LANDING_SPOT, SHIP_LANDING_SPOT].some((spot) => Math.hypot(x - spot.x, z - spot.z) < 30)) return 0.14;
  return Math.hypot(x, z + 10) < 125 ? 0.1 : -Infinity;
}

function groundColor(terrain: Terrain, x: number, z: number, out: Color): Color {
  const shore = coastline(z, terrain.flatRadius) - x;
  const patch = noise(x / 38, z / 38, 91);
  const fine = noise(x / 7, z / 7, 92);
  const grass = out.setHex(0x5d7436).lerp(new Color(0x8b8f4e), patch).lerp(new Color(0x46602b), Math.max(0, fine - 0.55));
  const dry = Math.max(0, noise(x / 130, z / 130, 93) - 0.62) * 1.8;
  grass.lerp(new Color(0xb3a06a), Math.min(1, dry));
  const sandiness = Math.min(1, Math.max(0, (260 + (patch - 0.5) * 120 + (fine - 0.5) * 40 - shore) / 70));
  grass.lerp(new Color(0xd6c194).lerp(new Color(0xc2ab7c), fine), sandiness);
  if (shore < 14) grass.lerp(new Color(0x8f7a55), Math.min(1, (14 - shore) / 10));
  if (shore < -20) grass.lerp(new Color(0x2e5a5c), Math.min(1, (-20 - shore) / 120));
  return grass;
}

/** Makes an opaque inner mesh and a fading outer mesh from the grid. */
export function gridMeshes(grid: TerrainGrid, paint: (x: number, z: number, out: Color) => Color, height: (ring: number, seg: number) => number, keep: (x: number, z: number) => boolean) {
  const { radii, segments } = grid;
  const extent = grid.terrain.extent;
  const count = radii.length * segments;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const alpha = new Float32Array(count);
  const tint = new Color();
  for (let i = 0; i < radii.length; i++) {
    for (let j = 0; j < segments; j++) {
      const n = i * segments + j;
      const [x, z] = grid.point(i, j);
      positions.set([x, height(i, j), z], n * 3);
      paint(x, z, tint);
      colors.set([tint.r, tint.g, tint.b], n * 3);
      const t = Math.min(1, Math.max(0, (radii[i]! / extent - FADE_START) / (0.985 - FADE_START)));
      alpha[n] = 1 - t * t * (3 - 2 * t);
    }
  }
  const inner: number[] = [];
  const outer: number[] = [];
  for (let i = 0; i < radii.length - 1; i++) {
    const list = radii[i]! / extent < FADE_START ? inner : outer;
    for (let j = 0; j < segments; j++) {
      const k = (j + 1) % segments;
      const a = i * segments + j;
      const b = i * segments + k;
      const c = a + segments;
      const d = b + segments;
      const [x, z] = grid.point(i + 1, j);
      if (!keep(x, z)) continue;
      if (i > 0) list.push(a, b, c);
      list.push(c, b, d);
    }
  }
  const shared = { position: new BufferAttribute(positions, 3), color: new BufferAttribute(colors, 3), aAlpha: new BufferAttribute(alpha, 1) };
  const whole = new BufferGeometry();
  whole.setAttribute('position', shared.position);
  whole.setIndex([...inner, ...outer]);
  whole.computeVertexNormals();
  return [inner, outer].map((index) => {
    const g = new BufferGeometry();
    for (const [name, value] of Object.entries(shared)) g.setAttribute(name, value);
    g.setAttribute('normal', whole.getAttribute('normal'));
    g.setIndex(index);
    return g;
  });
}

/** `presence` fades both meshes. All materials are transparent, so that a fade does not compile a new shader. */
export function addFaded(group: Group, geometries: BufferGeometry[], presence: Node<'float'>, make: () => ReturnType<typeof litMaterial>) {
  geometries.forEach((geometry, i) => {
    const material = make();
    material.transparent = true;
    material.opacityNode = i === 1 ? attribute<'float'>('aAlpha', 'float').mul(presence) : presence;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = -2;
    group.add(mesh);
  });
}

interface Instance {
  x: number;
  z: number;
  size: number;
  turn: number;
  squash: number;
  tint: number;
}

type HeightAt = (x: number, z: number) => number;

function instanced(group: Group, height: HeightAt, geometry: BufferGeometry, items: Instance[], sink: number, castShadow = true) {
  const mesh = new InstancedMesh(geometry, litMaterial(vec3(vertexColor()), float(0.95)), items.length);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const tint = new Color();
  items.forEach((item, i) => {
    turn.setFromAxisAngle(UP, item.turn);
    const y = height(item.x, item.z) - item.size * sink;
    matrix.compose(new Vector3(item.x, y, item.z), turn, new Vector3(item.size, item.size * item.squash, item.size));
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, tint.setScalar(item.tint));
  });
  mesh.frustumCulled = false;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
}

export function paintGeometry(geometry: BufferGeometry, tint: (y: number) => Color) {
  const p = geometry.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = tint(p.getY(i));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

function rockGeometry(seed: number, base: number) {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(0.7 + noise(v.x * 2 + v.y * 1.3, v.z * 2 - v.y, seed) * 0.65);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return paintGeometry(g, () => new Color(base));
}

function tuftGeometry() {
  const random = seeded(5);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let blade = 0; blade < 9; blade++) {
    const a = random() * Math.PI * 2;
    const reach = random() * 0.8;
    const bx = Math.cos(a) * reach * 0.6;
    const bz = Math.sin(a) * reach * 0.6;
    const side = 0.09;
    const tip = [bx * 2.1, 0.7 + random() * 0.6, bz * 2.1] as const;
    const left = [bx - Math.sin(a) * side, 0, bz + Math.cos(a) * side] as const;
    const right = [bx + Math.sin(a) * side, 0, bz - Math.cos(a) * side] as const;
    for (const tri of [[left, right, tip], [right, left, tip]]) {
      for (const v of tri) {
        positions.push(...v);
        normals.push(0, 1, 0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  return paintGeometry(g, (y) => new Color(0x4c6128).lerp(new Color(0xaeb368), Math.min(1, y)));
}

function scatter(count: number, seed: number, make: (random: () => number) => Instance | null): Instance[] {
  const random = seeded(seed);
  const items: Instance[] = [];
  for (let i = 0; i < count * 3 && items.length < count; i++) {
    const item = make(random);
    if (item) items.push(item);
  }
  return items;
}

const around = (random: () => number, cx: number, cz: number, radius: number, bias: number): [number, number] => {
  const a = random() * Math.PI * 2;
  const r = radius * random() ** bias;
  return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
};

function decorate(group: Group, grid: TerrainGrid, quality: number) {
  const terrain = grid.terrain;
  const height = (x: number, z: number) => grid.height(x, z) - SINK;
  const inland = (x: number, z: number, margin: number) => coastline(z, terrain.flatRadius) - x > margin;
  const clear = (x: number, z: number) => padHeight(false, x, z) < 0;
  const tufts = (count: number, seed: number, cx: number, cz: number, radius: number, size: number) =>
    scatter(count, seed, (random) => {
      const [x, z] = around(random, cx, cz, radius, 0.6);
      if (!clear(x, z) || !inland(x, z, 170) || noise(x / 22, z / 22, 95) < 0.42) return null;
      return { x, z, size: size * (0.6 + random() * 0.8), turn: random() * 7, squash: 0.8 + random() * 0.6, tint: 0.85 + random() * 0.3 };
    });
  const tuft = tuftGeometry();
  instanced(group, height, tuft, tufts(9000 * quality, 11, SHIP_LANDING_SPOT.x, SHIP_LANDING_SPOT.z, 190, 0.3), 0, false);
  instanced(group, height, tuft, tufts(5000 * quality, 12, 0, 0, 600, 0.45), 0, false);
  instanced(group, height, tuft, tufts(3500 * quality, 13, 1350, 0, 420, 0.55), 0, false);
  const bushes = scatter(900 * quality, 14, (random) => {
    const [x, z] = around(random, 0, 0, 2400, 0.55);
    if (Math.hypot(x, z) < 260 || !inland(x, z, 230) || noise(x / 140, z / 140, 96) < 0.55) return null;
    return { x, z, size: 0.5 + random() * 1.4, turn: random() * 7, squash: 0.55 + random() * 0.4, tint: 0.8 + random() * 0.4 };
  });
  instanced(group, height, rockGeometry(21, 0x6f8c42), bushes, 0.2);
  const pebbles = scatter(2500 * quality, 15, (random) => {
    const z = (random() - 0.5) * 900;
    const x = coastline(z, terrain.flatRadius) - 3 - random() ** 2 * 200;
    return { x, z, size: 0.03 + random() ** 3 * 0.12, turn: random() * 7, squash: 0.5, tint: 0.8 + random() * 0.6 };
  });
  instanced(group, height, rockGeometry(22, 0xc9b9a0), pebbles, 0.1);
}

/** The look of the ground of a body, for the marks that lie on it. */
export interface Skin {
  /** The color of the ground at a point. */
  tint(x: number, z: number, out: Color): Color;
  /** Makes a material with the light of the ground. `shade` multiplies the color of the material. */
  material(shade: Node<'vec3'>): MeshStandardNodeMaterial;
  /** A factor on the opacity of a mark at its place on the ground. */
  grip?: Node<'float'>;
}

/** The ground around a site. All positions are in the site frame. */
export interface Ground {
  group: Anchored;
  /** Fades the ground patch into the planet surface, and returns false when it is not visible. `height` is the height of the camera above the mean radius in m. */
  setViewHeight(height: number): boolean;
  /** The walking height. */
  ground: HeightAt;
  /** True where the ground has no pad. */
  soft(x: number, z: number): boolean;
  /** Without it, the marks look like the dust of the Moon. */
  skin?: Skin;
  /** The rocks that a person cannot walk through. */
  rocks?: RockField;
  /** Gives the sine of the angle of the Sun above the horizon of the site, for a haze of the ground. */
  setSunHeight?(sine: number): void;
}

export function fader(details: Group, presence: { value: number }, start: number, end: number) {
  return (height: number) => {
    const t = Math.min(1, Math.max(0, (height - start) / (end - start)));
    presence.value = 1 - t * t * (3 - 2 * t);
    details.visible = t === 0;
    return t < 1;
  };
}

export function buildMoonTerrain(field: MoonField, worker: Worker, lowQuality: boolean) {
  const group = new Anchored();
  const details = new Group();
  const presence = uniform(1);
  const surface = new MoonGround(field, presence, worker);
  const height = (x: number, z: number) => surface.ground(x, z);
  group.add(surface.mesh, details);
  const rocks = moonRocks(field, height, lowQuality);
  details.add(...rocks.meshes);
  const fade = fader(details, presence, 10000, 28000);
  return {
    group,
    surface,
    rocks: rocks.field,
    setViewHeight(viewHeight: number) {
      const visible = fade(viewHeight);
      surface.setPresence(presence.value);
      return visible;
    },
    ground: (x: number, z: number) => Math.max(height(x, z), padHeight(true, x, z)),
    soft: (x: number, z: number) => padHeight(true, x, z) < 0,
  } satisfies Ground & { surface: MoonGround; rocks: RockField };
}

/** Builds the visible ground around the Earth site. */
export function buildTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  const terrain = createTerrain(site, radius);
  const grid = new TerrainGrid(terrain, lowQuality ? 224 : 384);
  const group = new Anchored();
  const presence = uniform(1);
  const details = new Group();
  group.add(details);

  const grain = mx_noise_float(positionLocal.mul(3.1)).mul(0.14)
    .add(mx_noise_float(positionLocal.mul(0.31)).mul(0.1))
    .add(mx_noise_float(positionLocal.mul(11)).mul(0.07))
    .add(1);
  const ground = gridMeshes(grid, (x, z, out) => groundColor(terrain, x, z, out), (i, j) => grid.heights[i * grid.segments + j]! - SINK, () => true);
  addFaded(group, ground, presence, () => litMaterial(vec3(vertexColor()).mul(grain), float(0.96)));

  const level = (i: number, j: number) => {
    const [x, z] = grid.point(i, j);
    return SEA_LEVEL + terrain.height(x, z) - terrain.relief(x, z);
  };
  const water = gridMeshes(grid, (x, z, out) => {
    const depth = Math.min(1, Math.max(0, (x - coastline(z, terrain.flatRadius)) / 260));
    return out.setHex(0x3f8f94).lerp(new Color(0x14405e), depth);
  }, level, (x, z) => x > coastline(z, terrain.flatRadius) - 60);
  const waves = mx_noise_float(vec3(positionLocal.x.mul(0.21).add(time.mul(0.35)), positionLocal.z.mul(0.09), time.mul(0.2))).mul(0.16)
    .add(mx_noise_float(vec3(positionLocal.x.mul(0.9).sub(time.mul(0.5)), positionLocal.z.mul(0.5), time.mul(0.3))).mul(0.08))
    .add(1);
  addFaded(group, water, presence, () => litMaterial(vec3(vertexColor()).mul(waves), float(0.22)));

  decorate(details, grid, lowQuality ? 0.4 : 1);
  return {
    group,
    setViewHeight: fader(details, presence, 2500, 5500),
    ground: (x, z) => Math.max(grid.height(x, z) - SINK, padHeight(false, x, z)),
    soft: (x, z) => padHeight(false, x, z) < 0,
  };
}

const PRINTS = 1500;
const DUST = 6000;
const TRACKS = 3600;
/** The size in m of one piece of a wheel track. */
const TRACK_WIDTH = 0.36;
export const TRACK_LENGTH = 0.5;

/** Each print is this much nearer to the camera in m, along the line of sight. The ground does not cover it, and its place in the picture does not change. */
const PRINT_LIFT = 0.03;

/** Draws a boot sole. `height` draws the depth of the print, and the other version draws its mask. */
function soleTexture(height: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const sole = (grow: number) => {
    c.beginPath();
    c.ellipse(64, 78, 40 + grow, 58 + grow, 0, Math.PI, 0);
    c.bezierCurveTo(104 + grow, 130, 90 + grow, 150, 94 + grow, 196);
    c.ellipse(64, 200, 30 + grow, 38 + grow, 0, 0, Math.PI);
    c.bezierCurveTo(38 - grow, 150, 24 - grow, 130, 24 - grow, 78);
    c.closePath();
  };
  const layer = (style: string, grow: number, blur: number) => {
    c.filter = `blur(${blur}px)`;
    c.fillStyle = style;
    sole(grow);
    c.fill();
  };
  if (height) {
    c.fillStyle = '#909090';
    c.fillRect(0, 0, 128, 256);
    layer('#c4c4c4', 9, 5);
    layer('#303030', 0, 2.5);
    c.filter = 'blur(1.5px)';
    c.fillStyle = '#6c6c6c';
    for (let y = 36; y < 236; y += 20) c.fillRect(32, y, 64, 8);
  } else {
    layer('#ffffff', 9, 7);
  }
  return new CanvasTexture(canvas);
}

/** Draws a piece of a wheel track with the pattern of the treads. See `soleTexture` for `height`. */
function trackTexture(height: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const c = canvas.getContext('2d')!;
  if (height) {
    c.fillStyle = '#909090';
    c.fillRect(0, 0, 128, 192);
    c.filter = 'blur(5px)';
    c.fillStyle = '#bdbdbd';
    c.fillRect(6, -20, 116, 232);
    c.filter = 'blur(3px)';
    c.fillStyle = '#4c4c4c';
    c.fillRect(18, -20, 92, 232);
    c.filter = 'blur(2px)';
    c.strokeStyle = '#1c1c1c';
    c.lineWidth = 10;
    for (let y = -48; y < 240; y += 48) {
      c.beginPath();
      c.moveTo(20, y + 26);
      c.lineTo(64, y);
      c.lineTo(108, y + 26);
      c.stroke();
    }
  } else {
    const across = c.createLinearGradient(0, 0, 128, 0);
    for (const [at, alpha] of [[0, 0], [0.12, 1], [0.88, 1], [1, 0]] as const) across.addColorStop(at, `rgba(255,255,255,${alpha})`);
    c.fillStyle = across;
    c.fillRect(0, 0, 128, 192);
  }
  return new CanvasTexture(canvas);
}

/** Marks that lie on the ground. The oldest mark goes away when there are more than `count`. */
class Marks {
  readonly mesh: InstancedMesh;
  private next = 0;

  constructor(depthMap: CanvasTexture, mask: CanvasTexture, size: readonly [number, number], private count: number, soil: Soil, skin?: Skin) {
    const relief = smoothstep(0.2, 0.6, texture(depthMap).r);
    const material = skin ? skinMark(skin, relief) : moonMark(relief);
    material.positionNode = positionLocal.add(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal).normalize().mul(PRINT_LIFT));
    material.normalNode = reliefNormal(depthMap, soil.printDepth);
    const opacity = texture(mask).a.mul(soil.printStrength);
    material.opacityNode = skin?.grip ? opacity.mul(skin.grip) : opacity;
    material.transparent = true;
    material.depthWrite = false;
    this.mesh = new InstancedMesh(new PlaneGeometry(...size).rotateX(-Math.PI / 2), material, count);
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, new Color(0x000000));
    this.clear();
  }

  /** `tint` is the color of the instance: the albedo on the Moon, and the color of the ground with a `Skin`. */
  put(matrix: Matrix4, tint: Color) {
    const { mesh, next } = this;
    mesh.setMatrixAt(next, matrix);
    mesh.setColorAt(next, tint);
    this.next = (next + 1) % this.count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  clear() {
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** A mark on the Moon. `relief` is 0 at the bottom of a mark and 1 at its surface. */
function moonMark(relief: Node<'float'>) {
  const material = new MeshLambertNodeMaterial();
  const color = dustColor(mix(float(0.75), float(1), relief));
  const inSite = (v: Node<'vec4'>) => (terrainShade.toSite.mul(v) as unknown as Node<'vec4'>).xyz;
  material.colorNode = vec4(color.mul(dustLight(normalWorld)), 1);
  material.emissiveNode = color.mul(varyingProperty('vec3', 'vInstanceColor')).mul(nightLight(inSite(vec4(positionWorld, 1)), inSite(vec4(normalWorld, 0)).normalize()));
  return material;
}

/** A mark with the material of the ground. See `moonMark` for `relief`. */
function skinMark(skin: Skin, relief: Node<'float'>) {
  const material = skin.material(vec3(mix(float(0.68), float(1), relief)));
  // three.js applies the instance color to the diffuse color only.
  material.emissiveNode = (material.emissiveNode as Node<'vec3'>).mul(varyingProperty('vec3', 'vInstanceColor'));
  return material;
}

/** The view normal of a surface with a height map. `depth` is the height in m between black and white. `bumpMap` of three.js has no unit of length. */
function reliefNormal(map: Texture, depth: number): Node<'vec3'> {
  const across = positionView.dFdx();
  const along = positionView.dFdy();
  const normal = normalView.normalize();
  const here = texture(map, uv()).r;
  const risesX = texture(map, uv().add(uv().dFdx())).r.sub(here).mul(depth);
  const risesY = texture(map, uv().add(uv().dFdy())).r.sub(here).mul(depth);
  const sideX = along.cross(normal);
  const sideY = normal.cross(across);
  const area = across.dot(sideX);
  return area.abs().mul(normal).sub(area.sign().mul(sideX.mul(risesX).add(sideY.mul(risesY)))).normalize();
}

const CLOUDS = 500;
const GRAINS_PER_CLOUD = 5;
/** The time in s for which a cloud of dust exists. */
const CLOUD_SECONDS = 2.4;

/** Soft balls of fine dust. They grow and fade. */
class Clouds {
  readonly mesh: InstancedMesh;
  private fade = new InstancedBufferAttribute(new Float32Array(CLOUDS), 1).setUsage(DynamicDrawUsage);
  private items = Array.from({ length: CLOUDS }, () => ({ p: new Vector3(), v: new Vector3(), age: CLOUD_SECONDS, size: 0 }));
  private next = 0;

  constructor(private cloud: NonNullable<Soil['cloud']>, private drag: number) {
    const geometry = new IcosahedronGeometry(1, 2);
    geometry.setAttribute('aFade', this.fade);
    const material = litMaterial(vec3(...cloud.color), float(1));
    material.normalNode = transformNormalToView(vec3(0, 1, 0));
    material.opacityNode = attribute<'float'>('aFade', 'float').mul(normalViewGeometry.dot(positionViewDirection).abs().pow(2));
    material.transparent = true;
    material.depthWrite = false;
    this.mesh = new InstancedMesh(geometry, material, CLOUDS);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < CLOUDS; i++) this.mesh.setMatrixAt(i, zero);
  }

  /** `size` is a factor on the largest radius. */
  put(position: Vector3, velocity: Vector3, size: number) {
    const item = this.items[this.next]!;
    this.next = (this.next + 1) % CLOUDS;
    item.p.copy(position);
    item.v.copy(velocity);
    item.age = 0;
    item.size = this.cloud.size * size;
  }

  update(dt: number, wind: number) {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const slow = Math.exp(-this.drag * dt);
    this.items.forEach((item, i) => {
      if (item.age >= CLOUD_SECONDS) return;
      item.age += dt;
      item.v.set(wind + (item.v.x - wind) * slow, item.v.y * slow, item.v.z * slow);
      item.p.addScaledVector(item.v, dt);
      const part = Math.min(1, item.age / CLOUD_SECONDS);
      const radius = part < 1 ? item.size * (0.3 + 0.7 * Math.sqrt(part)) : 0;
      this.fade.setX(i, this.cloud.opacity * (1 - part));
      this.mesh.setMatrixAt(i, matrix.compose(item.p, rotation, new Vector3(radius, radius * 0.6, radius)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
  }

  clear() {
    for (const item of this.items) item.age = Math.min(item.age, CLOUD_SECONDS - 1e-4);
  }
}

/** Footprints, wheel tracks, and dust on loose ground. Without air, the dust falls in parabolas. */
export class Regolith {
  readonly group = new Group();
  private prints: Marks;
  private tracks: Marks;
  private dust: InstancedMesh;
  private clouds: Clouds | null;
  private particles = Array.from({ length: DUST }, () => ({ p: new Vector3(), v: new Vector3(), life: 0, floor: 0, size: 1 }));
  private nextParticle = 0;
  private cloudDue = 0;

  constructor(private terrain: Ground, private soil: Soil) {
    const { skin } = terrain;
    this.prints = new Marks(soleTexture(true), soleTexture(false), [1.25, 1.12], PRINTS, soil, skin);
    this.tracks = new Marks(trackTexture(true), trackTexture(false), [TRACK_WIDTH, TRACK_LENGTH * 1.02], TRACKS, soil, skin);
    const grain = litMaterial(vec3(...soil.grain), float(1));
    grain.normalNode = skin ? transformNormalToView(vec3(0, 1, 0)) : transformDirection(terrainShade.sun, cameraViewMatrix);
    this.dust = new InstancedMesh(new IcosahedronGeometry(1, 0), grain, DUST);
    this.dust.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dust.frustumCulled = false;
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < DUST; i++) this.dust.setMatrixAt(i, zero);
    this.group.add(this.prints.mesh, this.tracks.mesh, this.dust);
    this.clouds = soil.cloud ? new Clouds(soil.cloud, soil.drag) : null;
    if (this.clouds) this.group.add(this.clouds.mesh);
  }

  private lay(marks: Marks, x: number, z: number, yaw: number, size: Vector3) {
    const { ground, soft, skin } = this.terrain;
    if (!soft(x, z)) return;
    const reach = marks === this.tracks ? TRACK_LENGTH / 2 : size.z / 2;
    const normal = new Vector3(ground(x - reach, z) - ground(x + reach, z), 2 * reach, ground(x, z - reach) - ground(x, z + reach)).normalize();
    const turn = new Quaternion().setFromUnitVectors(UP, normal).multiply(new Quaternion().setFromAxisAngle(UP, yaw));
    const tint = new Color();
    if (skin) skin.tint(x, z, tint);
    else tint.setScalar((this.terrain as ReturnType<typeof buildMoonTerrain>).surface.field.albedo(x, z));
    marks.put(new Matrix4().compose(new Vector3(x, ground(x, z), z), turn, size), tint);
  }

  /** Leaves a footprint that lies on the slope. A pad does not take footprints. */
  step(x: number, z: number, yaw: number, width: number, length: number) {
    this.lay(this.prints, x, z, yaw, new Vector3(width, 1, length));
  }

  /** Leaves a piece of a wheel track with a length of `TRACK_LENGTH`. */
  track(x: number, z: number, yaw: number) {
    this.lay(this.tracks, x, z, yaw, new Vector3(1, 1, 1));
  }

  private emit(x: number, z: number, amount: number, size: number, velocity: (out: Vector3) => void) {
    if (!this.terrain.soft(x, z)) return;
    const y = this.terrain.ground(x, z);
    const count = Math.round(amount * this.soil.amount);
    for (let i = 0; i < count; i++) {
      const particle = this.particles[this.nextParticle]!;
      this.nextParticle = (this.nextParticle + 1) % DUST;
      const a = Math.random() * Math.PI * 2;
      particle.p.set(x + Math.cos(a) * 0.08, y + 0.02, z + Math.sin(a) * 0.08);
      velocity(particle.v);
      particle.v.multiplyScalar(this.soil.kick);
      particle.life = this.soil.life * (this.soil.drag > 0 ? 0.5 + Math.random() * 0.5 : 1);
      particle.floor = y - 0.3;
      particle.size = size;
      this.cloudDue += 1 / GRAINS_PER_CLOUD;
      if (this.cloudDue < 1) continue;
      this.cloudDue -= 1;
      this.clouds?.put(particle.p, particle.v, 0.6 + Math.random() * 0.4 + (size - 1) * 0.5);
    }
  }

  /** Throws dust up and along the velocity (`vx`, `vz`). A pad has no dust. */
  puff(x: number, z: number, vx: number, vz: number, amount: number) {
    this.emit(x, z, amount, 1, (out) => {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * 0.55;
      out.set(Math.cos(a) * s + vx * 0.25, 0.25 + Math.random() * 0.7, Math.sin(a) * s + vz * 0.25);
    });
  }

  /** Throws a fan of dust from a wheel. The mean velocity is (`vx`, `vy`, `vz`). */
  spray(x: number, z: number, vx: number, vy: number, vz: number, amount: number) {
    this.emit(x, z, amount, 1.9, (out) => {
      const strength = 0.35 + Math.random() * 0.75;
      out.set(vx * strength + (Math.random() - 0.5) * 0.7, vy * strength + Math.random() * 0.3, vz * strength + (Math.random() - 0.5) * 0.7);
    });
  }

  update(dt: number, gravity: number) {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const { drag, wind } = this.soil;
    const slow = Math.exp(-drag * dt);
    this.particles.forEach((particle, i) => {
      if (particle.life <= 0) return;
      particle.life -= dt;
      particle.v.y -= gravity * dt;
      if (drag > 0) particle.v.set(wind + (particle.v.x - wind) * slow, particle.v.y * slow, particle.v.z * slow);
      particle.p.addScaledVector(particle.v, dt);
      if (particle.p.y < particle.floor) particle.life = 0;
      const size = particle.life > 0 ? (0.0025 + (i % 5) * 0.0012) * particle.size : 0;
      this.dust.setMatrixAt(i, matrix.compose(particle.p, rotation, new Vector3(size, size, size)));
    });
    this.dust.instanceMatrix.needsUpdate = true;
    this.clouds?.update(dt, wind);
  }

  clear() {
    this.prints.clear();
    this.tracks.clear();
    this.clouds?.clear();
    for (const particle of this.particles) particle.life = Math.min(particle.life, 0.0001);
  }
}
