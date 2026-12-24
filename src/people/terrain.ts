import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion,
  CanvasTexture, Vector3, type Texture,
} from 'three';
import { MeshLambertNodeMaterial, type Node } from 'three/webgpu';
import { terrainShade } from '../core/terrainShade';
import type { MoonField } from './moon-field';
import { moonRocks } from './moon-rocks';
import { dustColor, dustLight, MoonGround } from './moon-ground';
import { attribute, cameraPosition, float, mix, modelWorldMatrixInverse, mx_noise_float, normalView, normalWorld, positionLocal, positionView, smoothstep, texture, time, uniform, uv, vec3, vec4, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { Anchored } from './anchored';
import { litMaterial } from './materials';
import { seeded } from './look';
import { createTerrain, noise, coastline, SEA_LEVEL, type Terrain } from './terrain-height';
import { TerrainGrid } from './terrain-grid';
import { EARTH_LANDING_SPOT, MOON_PAD_RADIUS, SHIP_LANDING_SPOT } from '../vehicle/layout';

/** The flat ground is this far below the mean radius, so that pad structures at ground level stay above it. */
const SINK = 0.03;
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
function gridMeshes(grid: TerrainGrid, paint: (x: number, z: number, out: Color) => Color, height: (ring: number, seg: number) => number, keep: (x: number, z: number) => boolean) {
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
function addFaded(group: Group, geometries: BufferGeometry[], presence: Node<'float'>, make: () => ReturnType<typeof litMaterial>) {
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

function paintGeometry(geometry: BufferGeometry, tint: (y: number) => Color) {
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

/** The ground around a site. All positions are in the site frame. */
export interface Ground {
  group: Anchored;
  /** Fades the ground patch into the planet surface, and returns false when it is not visible. `height` is the height of the camera above the mean radius in m. */
  setViewHeight(height: number): boolean;
  /** The walking height. */
  ground: HeightAt;
  /** True where the ground has no pad. */
  soft(x: number, z: number): boolean;
}

function fader(details: Group, presence: { value: number }, start: number, end: number) {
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
  details.add(...moonRocks(field, height, lowQuality));
  terrainShade.toSite.onRenderUpdate(() => {
    terrainShade.toSite.value.copy(group.matrixWorld).invert();
  });
  const fade = fader(details, presence, 10000, 28000);
  return {
    group,
    surface,
    setViewHeight(viewHeight: number) {
      const visible = fade(viewHeight);
      surface.setPresence(presence.value);
      return visible;
    },
    ground: (x: number, z: number) => Math.max(height(x, z), padHeight(true, x, z)),
    soft: (x: number, z: number) => padHeight(true, x, z) < 0,
  } satisfies Ground & { surface: MoonGround };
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
const DUST = 900;
/** The depth in m of a footprint in the light. The mesh of the ground stays flat. */
const PRINT_DEPTH = 0.03;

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

/** Footprints and dust in the regolith. Dust has no air drag on the Moon, so it falls in parabolas. */
export class Regolith {
  readonly group = new Group();
  private prints: InstancedMesh;
  private dust: InstancedMesh;
  private particles = Array.from({ length: DUST }, () => ({ p: new Vector3(), v: new Vector3(), life: 0, floor: 0 }));
  private nextPrint = 0;
  private nextParticle = 0;

  constructor(private terrain: ReturnType<typeof buildMoonTerrain>) {
    const depthMap = soleTexture(true);
    const height = texture(depthMap);
    const material = new MeshLambertNodeMaterial();
    material.colorNode = vec4(dustColor(mix(float(0.75), float(1), smoothstep(0.2, 0.6, height.r))).mul(dustLight(normalWorld)), 1);
    material.positionNode = positionLocal.add(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal).normalize().mul(PRINT_LIFT));
    material.normalNode = reliefNormal(depthMap, PRINT_DEPTH);
    material.opacityNode = texture(soleTexture(false)).a;
    material.transparent = true;
    material.depthWrite = false;
    this.prints = new InstancedMesh(new PlaneGeometry(1.25, 1.12).rotateX(-Math.PI / 2), material, PRINTS);
    this.prints.receiveShadow = true;
    this.dust = new InstancedMesh(new IcosahedronGeometry(1, 0), litMaterial(vec3(0.17, 0.166, 0.16), float(1)), DUST);
    this.dust.instanceMatrix.setUsage(DynamicDrawUsage);
    this.prints.renderOrder = -1;
    for (const mesh of [this.prints, this.dust]) {
      mesh.frustumCulled = false;
      const zero = new Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, zero);
      this.group.add(mesh);
    }
    for (let i = 0; i < PRINTS; i++) this.prints.setColorAt(i, new Color(0x000000));
  }

  /** Leaves a footprint that lies on the slope. A pad does not take footprints. */
  step(x: number, z: number, yaw: number, width: number, length: number) {
    const { ground, soft, surface } = this.terrain;
    if (!soft(x, z)) return;
    const reach = length / 2;
    const normal = new Vector3(ground(x - reach, z) - ground(x + reach, z), 2 * reach, ground(x, z - reach) - ground(x, z + reach)).normalize();
    const turn = new Quaternion().setFromUnitVectors(UP, normal).multiply(new Quaternion().setFromAxisAngle(UP, yaw));
    const position = new Vector3(x, ground(x, z), z);
    this.prints.setMatrixAt(this.nextPrint, new Matrix4().compose(position, turn, new Vector3(width, 1, length)));
    this.prints.setColorAt(this.nextPrint, new Color().setScalar(surface.field.albedo(x, z)));
    this.nextPrint = (this.nextPrint + 1) % PRINTS;
    this.prints.instanceMatrix.needsUpdate = true;
    this.prints.instanceColor!.needsUpdate = true;
  }

  /** Throws dust up and along the velocity (`vx`, `vz`). A pad has no dust. */
  puff(x: number, z: number, vx: number, vz: number, amount: number) {
    if (!this.terrain.soft(x, z)) return;
    const y = this.terrain.ground(x, z);
    for (let i = 0; i < amount; i++) {
      const particle = this.particles[this.nextParticle]!;
      this.nextParticle = (this.nextParticle + 1) % DUST;
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * 0.55;
      particle.p.set(x + Math.cos(a) * 0.08, y + 0.02, z + Math.sin(a) * 0.08);
      particle.v.set(Math.cos(a) * s + vx * 0.25, 0.25 + Math.random() * 0.7, Math.sin(a) * s + vz * 0.25);
      particle.life = 2;
      particle.floor = y;
    }
  }

  update(dt: number, gravity: number) {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    this.particles.forEach((particle, i) => {
      if (particle.life <= 0) return;
      particle.life -= dt;
      particle.v.y -= gravity * dt;
      particle.p.addScaledVector(particle.v, dt);
      if (particle.p.y < particle.floor) particle.life = 0;
      const size = particle.life > 0 ? 0.0025 + (i % 5) * 0.0012 : 0;
      this.dust.setMatrixAt(i, matrix.compose(particle.p, rotation, new Vector3(size, size, size)));
    });
    this.dust.instanceMatrix.needsUpdate = true;
  }

  clear() {
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < PRINTS; i++) this.prints.setMatrixAt(i, zero);
    this.prints.instanceMatrix.needsUpdate = true;
    for (const particle of this.particles) particle.life = 0.0001;
  }
}
