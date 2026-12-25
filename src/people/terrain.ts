import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion,
  CanvasTexture, Vector3, type DataTexture, type Texture,
} from 'three';
import { MeshLambertNodeMaterial, type MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { terrainShade } from '../core/terrainShade';
import type { MoonField } from './moon-field';
import type { MoonStart } from './moon-light.worker';
import { moonRocks } from './moon-rocks';
import type { RockField } from './rock-field';
import type { Soil } from './soils';
import { dustColor, dustLight, MoonGround, nightLight } from './moon-ground';
import { attribute, cameraPosition, cameraViewMatrix, float, mix, modelWorldMatrixInverse, normalView, normalViewGeometry, normalWorld, positionLocal, positionView, positionViewDirection, positionWorld, smoothstep, texture, transformDirection, transformNormalToView, uniform, uv, varyingProperty, vec3, vec4 } from 'three/tsl';
import { Anchored } from './anchored';
import { litMaterial } from './materials';
import { Scatter, shiftInstances } from './scatter';
import { GROUND_STEP, type Place } from './terrain-height';
import { MOON_PAD_RADIUS } from '../vehicle/layout';

/** The flat ground is this far below the mean radius, so that pad structures at ground level stay above it. */
export const SINK = 0.03;
const UP = new Vector3(0, 1, 0);
/** The pattern of the grain starts again after this distance in m, because the numbers of the GPU have a limited precision. */
const GRAIN_PERIOD = 16384;
export const wrapGrain = (v: number) => ((v % GRAIN_PERIOD) + GRAIN_PERIOD) % GRAIN_PERIOD;

/** Colors the vertices of a geometry by their height. */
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

/** The look of the ground of a body, for the marks that lie on it. */
export interface Skin {
  /** The color of the ground at a point. */
  tint(x: number, z: number, out: Color): Color;
  /** Makes a material with the light of the ground. `shade` multiplies the color of the material. */
  material(shade: Node<'vec3'>): MeshStandardNodeMaterial;
  /** A factor on the opacity of a mark at its place on the ground. */
  grip?: Node<'float'>;
}

export type HeightAt = (x: number, z: number) => number;

/** A change of the center of the ground. `rise` gives the change of the height of all things at a map position. */
export interface GroundMove {
  old: Place;
  center: Place;
  rise: HeightAt;
}

/** The ground around the player. All positions are on the map of the site, and heights are above the plane that touches `center`. */
export interface Ground {
  /** Its zero point is `center`. */
  group: Anchored;
  readonly center: Place;
  /** Keeps the ground around the player. It returns the change when the ground gets a new center. */
  follow(player: Place, dt: number): GroundMove | null;
  /** Fades the ground patch into the planet surface, and returns false when it is not visible. `height` is the height of the camera above the mean radius in m. */
  setViewHeight(height: number): boolean;
  /** How much of the ground is visible, from 0 to 1. See `setViewHeight`. */
  readonly presence: number;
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

/** Builds the visible ground of the Moon. `upload` sends a texture to the GPU. */
export function buildMoonTerrain(field: MoonField, start: MoonStart, worker: Worker, lowQuality: boolean, upload: (map: DataTexture) => void) {
  const group = new Anchored();
  const details = new Group();
  const presence = uniform(1);
  const offset = uniform(new Vector3());
  const surface = new MoonGround(field, start, presence, worker);
  const height = (x: number, z: number) => surface.ground(x, z);
  const scatter = new Scatter(moonRocks(field, positionLocal.add(offset), lowQuality), height, true);
  details.add(scatter.group);
  group.add(surface.mesh, details);
  const fade = fader(details, presence, 10000, 28000);
  const pad = (x: number, z: number) => (Math.hypot(x, z) < MOON_PAD_RADIUS ? 0.1 : -Infinity);
  return {
    group,
    surface,
    get center() {
      return surface.center;
    },
    follow(player) {
      const old = surface.center;
      const changed = surface.follow(player, upload);
      const { center } = surface;
      const rise: HeightAt = (x, z) => field.curve(x - old.x, z - old.z) - field.curve(x - center.x, z - center.z);
      if (changed) {
        offset.value.set(wrapGrain(center.x), 0, wrapGrain(center.z));
        scatter.move(center, rise);
      }
      const far = Math.hypot(player.x - old.x, player.z - old.z) > GROUND_STEP * 2;
      if (changed && far) scatter.settle();
      scatter.update(player, changed && far ? Infinity : undefined);
      return changed ? { old, center, rise } : null;
    },
    rocks: scatter.field,
    get presence() {
      return presence.value;
    },
    setViewHeight(viewHeight: number) {
      const visible = fade(viewHeight);
      surface.setPresence(presence.value);
      return visible;
    },
    ground: (x, z) => Math.max(height(x, z), pad(x, z) - field.curve(x - surface.center.x, z - surface.center.z)),
    soft: (x, z) => pad(x, z) < 0,
  } satisfies Ground & { surface: MoonGround };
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

const CLOUDS = 1000;
const GRAINS_PER_CLOUD = 5;
/** The time in s for which a cloud of dust exists. */
const CLOUD_SECONDS = 2.4;

/** Soft balls of fine dust. In air they grow, float, and fade. In a vacuum they fly in arcs and end on the ground. */
class Clouds {
  readonly mesh: InstancedMesh;
  private fade = new InstancedBufferAttribute(new Float32Array(CLOUDS), 1).setUsage(DynamicDrawUsage);
  private items = Array.from({ length: CLOUDS }, () => ({ p: new Vector3(), v: new Vector3(), age: CLOUD_SECONDS, size: 0, floor: 0 }));
  private next = 0;
  private center: Place = { x: 0, z: 0 };

  /** `light` is the view normal that gives the balls their light. */
  constructor(private cloud: Soil['cloud'], private drag: number, light: Node<'vec3'>) {
    const geometry = new IcosahedronGeometry(1, 2);
    geometry.setAttribute('aFade', this.fade);
    const material = litMaterial(vec3(...cloud.color), float(1));
    material.normalNode = light;
    material.opacityNode = attribute<'float'>('aFade', 'float').mul(normalViewGeometry.dot(positionViewDirection).abs().pow(3));
    material.transparent = true;
    material.depthWrite = false;
    this.mesh = new InstancedMesh(geometry, material, CLOUDS);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < CLOUDS; i++) this.mesh.setMatrixAt(i, zero);
  }

  /** `size` is a factor on the largest radius. */
  put(position: Vector3, velocity: Vector3, size: number, floor: number) {
    const item = this.items[this.next]!;
    this.next = (this.next + 1) % CLOUDS;
    item.p.copy(position);
    item.v.copy(velocity);
    item.age = 0;
    item.floor = floor;
    item.size = this.cloud.size * size;
  }

  /** Keeps the clouds at their places when the ground gets a new center. */
  move(old: Place, center: Place, rise: HeightAt) {
    for (const item of this.items) {
      const up = rise(item.p.x, item.p.z);
      item.p.y += up;
      item.floor += up;
    }
    shiftInstances(this.mesh, old, center, rise);
    this.center = center;
  }

  update(dt: number, wind: number, gravity: number) {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const slow = Math.exp(-this.drag * dt);
    this.items.forEach((item, i) => {
      if (item.age >= CLOUD_SECONDS) return;
      item.age += dt;
      item.v.set(wind + (item.v.x - wind) * slow, item.v.y * slow, item.v.z * slow);
      if (this.drag === 0) item.v.y -= gravity * dt;
      item.p.addScaledVector(item.v, dt);
      if (this.drag === 0 && item.p.y < item.floor) item.age = CLOUD_SECONDS;
      const part = Math.min(1, item.age / CLOUD_SECONDS);
      const radius = part < 1 ? item.size * (0.3 + 0.7 * Math.sqrt(part)) : 0;
      this.fade.setX(i, this.cloud.opacity * (1 - part));
      this.mesh.setMatrixAt(i, matrix.compose(new Vector3(item.p.x - this.center.x, item.p.y, item.p.z - this.center.z), rotation, new Vector3(radius, radius * 0.6, radius)));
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
  private clouds: Clouds;
  private particles = Array.from({ length: DUST }, () => ({ p: new Vector3(), v: new Vector3(), life: 0, floor: 0, size: 1 }));
  private nextParticle = 0;
  private cloudDue = 0;
  /** The zero point of the instances. The grains have map positions. */
  private center: Place = { x: 0, z: 0 };

  constructor(private terrain: Ground, private soil: Soil) {
    const { skin } = terrain;
    this.prints = new Marks(soleTexture(true), soleTexture(false), [1.25, 1.12], PRINTS, soil, skin);
    this.tracks = new Marks(trackTexture(true), trackTexture(false), [TRACK_WIDTH, TRACK_LENGTH * 1.02], TRACKS, soil, skin);
    const grain = litMaterial(vec3(...soil.grain), float(1));
    const light = skin ? transformNormalToView(vec3(0, 1, 0)) : (transformDirection(terrainShade.sun, cameraViewMatrix) as unknown as Node<'vec3'>);
    grain.normalNode = light;
    this.dust = new InstancedMesh(new IcosahedronGeometry(1, 0), grain, DUST);
    this.dust.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dust.frustumCulled = false;
    const zero = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < DUST; i++) this.dust.setMatrixAt(i, zero);
    this.clouds = new Clouds(soil.cloud, soil.drag, light);
    this.group.add(this.prints.mesh, this.tracks.mesh, this.dust, this.clouds.mesh);
  }

  /** Keeps all marks and grains at their places when the ground gets a new center. */
  move({ old, center, rise }: GroundMove) {
    for (const mesh of [this.prints.mesh, this.tracks.mesh, this.dust]) shiftInstances(mesh, old, center, rise);
    for (const particle of this.particles) {
      if (particle.life <= 0) continue;
      const up = rise(particle.p.x, particle.p.z);
      particle.p.y += up;
      particle.floor += up;
    }
    this.clouds.move(old, center, rise);
    this.center = center;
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
    marks.put(new Matrix4().compose(new Vector3(x - this.center.x, ground(x, z), z - this.center.z), turn, size), tint);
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
      particle.size = size * this.soil.coarse;
      this.cloudDue += 1 / GRAINS_PER_CLOUD;
      if (this.cloudDue < 1) continue;
      this.cloudDue -= 1;
      this.clouds.put(particle.p, particle.v, 0.6 + Math.random() * 0.4 + (size - 1) * 0.5, y - 0.1);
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
      this.dust.setMatrixAt(i, matrix.compose(new Vector3(particle.p.x - this.center.x, particle.p.y, particle.p.z - this.center.z), rotation, new Vector3(size, size, size)));
    });
    this.dust.instanceMatrix.needsUpdate = true;
    this.clouds.update(dt, wind, gravity);
  }

  clear() {
    this.prints.clear();
    this.tracks.clear();
    this.clouds.clear();
    for (const particle of this.particles) particle.life = Math.min(particle.life, 0.0001);
  }
}
