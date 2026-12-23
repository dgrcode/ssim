/** Painted billows of steam, exhaust, and dust around a launch site, and the smoke trail. All positions are in the site frame. */
import { DynamicDrawUsage, Group, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, Quaternion, Vector3, Color, type Camera, type Object3D } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, cross, dot, float, length, max, mix, normalize, positionGeometry, smoothstep, step, uniform, varying, vec3 } from 'three/tsl';
import { BILLOW_VARIANTS, billowGeometry } from './billows';
import { smooth } from './logic';

/** One new puff. Speeds are in m/s, sizes are radii in m, and times are game seconds. */
export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  endRadius: number;
  /** Seconds until the radius is most of the way to `endRadius`. */
  growth: number;
  life: number;
  opacity: number;
  /** The fraction of the velocity that the puff loses each second. */
  drag: number;
  /** Acceleration along +Y in m/s². */
  lift: number;
  /** From 0 (white steam) to 1 (brown dust). */
  dust: number;
  /** From 0 to 1. The glow of hot gas inside a new puff. */
  heat: number;
}

interface Live extends Puff {
  age: number;
  size: number;
  alpha: number;
  turn: Quaternion;
  seed: number;
  visible: number;
}

/** One point of the smoke trail. */
interface Node {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** The distance to the previous point when the point was made. */
  spacing: number;
  age: number;
  seed: number;
  turn: Quaternion;
}

/** The light on the clouds. Directions and positions are in the site frame. */
export interface CloudLight {
  sun: Vector3;
  sunColor: Color;
  /** From 0 (night) to 1 (day). */
  day: number;
  fire: Vector3;
  fireStrength: number;
  /** The two ends of the vehicle. Billows move away from the line of sight to it. */
  rocket: { from: Vector3; to: Vector3 };
}

const CELL = 18;
const GRID = [52, 22, 44] as const;
const ORIGIN = [-468, -18, -396] as const;

/** A coarse density volume that gives each puff the shadow of the other puffs. */
function createShadows() {
  const density = new Float32Array(GRID[0] * GRID[1] * GRID[2]);
  const index = (x: number, y: number, z: number) => {
    const i = Math.floor((x - ORIGIN[0]) / CELL);
    const j = Math.floor((y - ORIGIN[1]) / CELL);
    const k = Math.floor((z - ORIGIN[2]) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= GRID[0] || j >= GRID[1] || k >= GRID[2] ? -1 : i + GRID[0] * (j + GRID[1] * k);
  };
  return {
    fill(puffs: readonly Live[]): void {
      density.fill(0);
      for (const p of puffs) {
        const r = p.size * 0.8;
        const steps = Math.max(Math.ceil(r / CELL), 1);
        for (let a = -steps; a <= steps; a++) {
          for (let b = -steps; b <= steps; b++) {
            for (let c = -steps; c <= steps; c++) {
              if ((a * a + b * b + c * c) * CELL * CELL > r * r + CELL * CELL * 0.5) continue;
              const at = index(p.x + a * CELL, p.y + b * CELL, p.z + c * CELL);
              if (at >= 0) density[at] = Math.min(density[at]! + p.alpha * 0.4, 1);
            }
          }
        }
      }
    },
    /** The fraction of the sunlight that reaches a puff, from 0 to 1. */
    light(p: Live, sun: Vector3): number {
      let sum = 0;
      for (let s = 0; s < 9; s++) {
        const t = p.size * 0.75 + s * CELL;
        const at = index(p.x + sun.x * t, p.y + sun.y * t, p.z + sun.z * t);
        if (at >= 0) sum += density[at]!;
      }
      return Math.exp(-sum * 0.55);
    },
  };
}

const STRIDE = 16;
const TRAIL_LIFE = 210;

export function createClouds(capacity: number, trailCapacity: number) {
  const view = {
    sun: uniform(new Vector3(0, 1, 0)), fire: uniform(new Vector3()), eye: uniform(new Vector3()),
    fireStrength: uniform(0), mouth: uniform(new Vector3()), mouthStrength: uniform(0), day: uniform(1), warmth: uniform(new Vector3(1, 1, 1)),
  };

  /** One draw call for each billow shape. */
  const variants = Array.from({ length: BILLOW_VARIANTS }, (_, variant) => {
    const size = capacity + trailCapacity;
    const data = new InstancedInterleavedBuffer(new Float32Array(size * STRIDE), STRIDE).setUsage(DynamicDrawUsage);
    const geometry = billowGeometry(variant);
    ['place', 'turn', 'look', 'tint'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)));
    geometry.instanceCount = 0;

    /** The middle and the radius. */
    const place = attribute('place', 'vec4');
    const turn = attribute('turn', 'vec4');
    /** Pose, heat, sunlight, dissolve. */
    const look = attribute('look', 'vec4');
    const tint = attribute('tint', 'vec4');
    const info = attribute('info', 'vec3');
    const rotate = (v: any) => v.add(cross(turn.xyz, cross(turn.xyz, v).add(v.mul(turn.w))).mul(2));

    const posed = mix(positionGeometry, attribute('position2', 'vec3'), look.x);
    const placed = place.xyz.add(rotate(posed).mul(place.w));
    const world = vec3(placed.x, max(placed.y, place.y.mul(0.02).min(1.5)), placed.z);
    const point: any = varying(world);
    const middle: any = varying(place.xyz);
    const around: any = varying(rotate(mix(attribute('normal', 'vec3'), attribute('normal2', 'vec3'), look.x)));
    const open = varying(mix(info.x, info.y, look.x));
    const values = varying(vec3(look.y, look.z, look.w));
    const hole = varying(info.z);
    const dust = varying(tint.x);

    const normal = normalize(around);
    const form = normalize(mix(normal, normalize(point.sub(middle)), 0.4));
    const lambert = dot(form, view.sun).mul(0.5).add(0.5);
    const key = lambert.sub(open.oneMinus().mul(0.23)).sub(values.y.oneMinus().mul(0.3));
    const band = (at: number) => smoothstep(at - 0.025, at + 0.025, key);
    let paint: any = mix(vec3(0.27, 0.3, 0.52), vec3(0.5, 0.52, 0.72), band(0.3));
    paint = mix(paint, vec3(0.95, 0.9, 0.9), band(0.53));
    paint = mix(paint, vec3(1.75, 1.58, 1.34), band(0.76));
    paint = paint.mul(view.warmth).mul(mix(vec3(1), vec3(0.74, 0.58, 0.4), dust)).mul(view.day.mul(0.93).add(0.07));

    const toEye = normalize(view.eye.sub(point));
    const rim = smoothstep(0.66, 0.74, dot(normal, toEye).oneMinus()).mul(smoothstep(0.5, 0.62, lambert)).mul(values.y);
    paint = paint.add(vec3(0.75, 0.62, 0.45).mul(rim).mul(view.day));

    const toFire = view.fire.sub(point);
    const range = length(toFire).sub(dot(normal, normalize(toFire)).mul(15)).add(open.oneMinus().mul(-9));
    const reach = view.fireStrength.clamp(0, 1);
    const within = (limit: number, soft: number) => smoothstep(reach.mul(limit).sub(soft), reach.mul(limit).add(soft), range).oneMinus().mul(step(0.02, reach));
    paint = mix(paint, vec3(1.0, 0.36, 0.36), within(98, 4).mul(0.82));
    paint = mix(paint, vec3(2.3, 0.62, 0.05), within(68, 3));
    paint = mix(paint, vec3(3.4, 1.75, 0.22), within(43, 3));

    const flame = values.x.mul(dot(normal, view.sun).mul(0.12).add(open.oneMinus().mul(0.3)).add(1));
    paint = mix(paint, vec3(2.3, 0.62, 0.05), smoothstep(0.34, 0.42, flame));
    paint = mix(paint, vec3(3.4, 1.75, 0.22), smoothstep(0.66, 0.74, flame));

    const gap = length(view.mouth.sub(point)).add(open.oneMinus().mul(-11)).sub(dot(normal, view.sun).mul(7));
    const near = (limit: number) => smoothstep(limit - 3, limit + 3, gap).oneMinus().mul(step(0.5, view.mouthStrength));
    const facet = mix(float(0.62), float(1), band(0.55));
    paint = mix(paint, vec3(2.3, 0.62, 0.05).mul(facet), near(36));
    paint = mix(paint, vec3(3.4, 1.75, 0.22).mul(facet), near(19));

    const material = new MeshBasicNodeMaterial();
    material.positionNode = world;
    material.colorNode = paint;
    material.opacityNode = step(values.z, hole.mul(0.96).add(float(0.02)));
    material.alphaTest = 0.5;

    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { mesh, geometry, data, used: 0 };
  });

  const group = new Group();
  group.add(...variants.map((v) => v.mesh));

  const live: Live[] = [];
  const trail: Node[] = [];
  const shadows = createShadows();
  const eye = new Vector3();
  const spot = new Vector3();
  const sight = new Vector3();
  const axis = new Vector3();
  const rotation = new Quaternion();
  const roll = new Quaternion();
  let next = 0;
  let made = 0;

  const randomTurn = () => new Quaternion(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();

  /** The largest radius that does not hide the vehicle and does not contain the camera. */
  function allowed(center: Vector3, radius: number, rocket: CloudLight['rocket']): number {
    let limit = Math.min(radius, center.distanceTo(eye) * 0.45);
    for (let i = 0; i <= 7; i++) {
      sight.copy(rocket.from).lerp(rocket.to, i / 7).sub(eye);
      spot.copy(center).sub(eye);
      const t = spot.dot(sight) / sight.lengthSq();
      if (t <= 0 || t >= 1) continue;
      limit = Math.min(limit, Math.max(spot.addScaledVector(sight, -t).length() - 6, 0) * 0.9);
    }
    return limit;
  }

  function push(variant: number, center: Vector3, radius: number, turn: Quaternion, pose: number, heat: number, sunlight: number, dissolve: number, dust: number): void {
    const v = variants[variant]!;
    const at = v.used++ * STRIDE;
    const a = v.data.array as Float32Array;
    a[at] = center.x;
    a[at + 1] = center.y;
    a[at + 2] = center.z;
    a[at + 3] = radius;
    a[at + 4] = turn.x;
    a[at + 5] = turn.y;
    a[at + 6] = turn.z;
    a[at + 7] = turn.w;
    a[at + 8] = pose;
    a[at + 9] = heat;
    a[at + 10] = sunlight;
    a[at + 11] = dissolve;
    a[at + 12] = dust;
  }

  function upload(): void {
    for (const v of variants) {
      v.geometry.instanceCount = v.used;
      v.mesh.visible = v.used > 0;
      v.data.clearUpdateRanges();
      v.data.addUpdateRange(0, v.used * STRIDE);
      v.data.needsUpdate = true;
      v.used = 0;
    }
  }

  const center = new Vector3();

  return {
    group,
    capacity,
    get count(): number {
      return live.length + trail.length;
    },
    add(puff: Puff): void {
      const item: Live = { ...puff, age: 0, size: puff.radius, alpha: 0, turn: randomTurn(), seed: Math.random(), visible: 1 };
      next++;
      if (live.length < capacity) live.push(item);
      else live[next % capacity] = item;
    },
    /** Adds a point at the young end of the smoke trail. `spacing` is the distance from the previous point. */
    addTrail(x: number, y: number, z: number, spacing: number): void {
      const n = made++;
      const swell = 1 + 0.26 * Math.sin(n * 0.47) + 0.2 * Math.sin(n * 0.173 + 2) + (Math.random() - 0.5) * 0.4;
      if (trail.length >= trailCapacity) trail.shift();
      view.mouth.value.set(x, y, z);
      trail.push({ x, y, z, spacing, radius: spacing * 0.95 * swell, age: 0, seed: Math.random(), turn: randomTurn() });
    },
    clear(): void {
      live.length = trail.length = 0;
      upload();
    },
    /** `dt` is game seconds. `site` is the object that has the site frame, and it is the parent of the billows. */
    update(dt: number, light: CloudLight, site: Object3D, camera: Camera): void {
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]!;
        if ((p.age += dt) >= p.life) {
          live[i] = live[live.length - 1]!;
          live.pop();
          continue;
        }
        const keep = Math.exp(-p.drag * dt);
        const travel = p.drag > 0.001 ? (1 - keep) / p.drag : dt;
        p.x += p.vx * travel;
        p.y += p.vy * travel + p.lift * dt * dt * 0.5;
        p.z += p.vz * travel;
        p.vx *= keep;
        p.vy = p.vy * keep + p.lift * dt;
        p.vz *= keep;
        p.size = (p.endRadius + (p.radius - p.endRadius) * Math.exp(-p.age / p.growth)) * (1 + p.age * 0.018);
        if (p.y < p.size * 0.38) p.y = p.size * 0.38;
        p.alpha = 1 - smooth(0.6, 1, p.age / p.life);
      }
      for (let i = trail.length - 1; i >= 0; i--) if ((trail[i]!.age += dt) >= TRAIL_LIFE) trail.splice(i, 1);
      if (live.length === 0 && trail.length === 0) {
        upload();
        return;
      }

      site.updateMatrixWorld();
      camera.updateMatrixWorld();
      site.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
      view.eye.value.copy(eye);
      view.sun.value.copy(light.sun);
      view.fire.value.copy(light.fire);
      view.fireStrength.value = light.fireStrength;
      view.day.value = light.day;
      view.mouthStrength.value = trail.length > 0 && trail[trail.length - 1]!.age < 0.6 + dt ? 1 : 0;
      const { r, g, b } = light.sunColor;
      const top = Math.max(r, g, b, 0.001);
      view.warmth.value.set(0.7 + (0.3 * r) / top, 0.7 + (0.3 * g) / top, 0.7 + (0.3 * b) / top);

      shadows.fill(live);
      for (const p of live) {
        p.visible = shadows.light(p, light.sun);
        const grow = 0.35 + 0.65 * smooth(0, 0.5, p.age);
        const radius = allowed(center.set(p.x, p.y, p.z), p.size * 1.08 * grow * (0.6 + 0.4 * p.alpha), light.rocket);
        if (radius < 0.6) continue;
        const speed = Math.hypot(p.vx, p.vz);
        axis.set(-p.vz, 0, p.vx).divideScalar(speed || 1);
        rotation.copy(p.turn).premultiply(roll.setFromAxisAngle(axis, -(1 - Math.exp(-p.age / 3)) * 2.2));
        const pose = 0.5 - 0.5 * Math.cos(p.age * (0.5 + p.seed * 0.5) + p.seed * 6.3);
        push(Math.floor(p.seed * BILLOW_VARIANTS), center, radius, rotation, pose, p.heat * Math.max(1 - p.age / 2.2, 0) * 0.75, p.visible, 1 - p.alpha, p.dust);
      }

      for (const n of trail) {
        const spread = 1 - Math.exp(-n.age / 2.2);
        const thin = smooth(9000, 13_500, n.y);
        const swell = n.radius / (n.spacing * 0.95);
        const grown = (n.radius + (22 * spread + 30 * (1 - Math.exp(-n.age / 25))) * swell) * (0.55 + 0.45 * smooth(0, 0.8, n.age));
        const size = Math.max(grown, n.spacing * 0.95) * (1 - thin);
        const wind = n.age * smooth(30, 500, n.y);
        const sway = size * (0.08 + 0.24 * spread);
        const a = n.seed * 6.283;
        center.set(n.x + wind * 1.6 + Math.cos(a) * sway, Math.max(n.y + Math.sin(a * 3) * sway * 0.6, size * 0.3), n.z + wind * 0.6 + Math.sin(a) * sway);
        const radius = allowed(center, size, light.rocket);
        if (radius < 0.6) continue;
        rotation.copy(n.turn).premultiply(roll.setFromAxisAngle(axis.set(0, 1, 0), (n.seed - 0.5) * spread * 3));
        const pose = 0.5 - 0.5 * Math.cos(n.age * 0.45 + a);
        const dissolve = Math.max(smooth(TRAIL_LIFE * 0.6, TRAIL_LIFE, n.age), thin * 0.8);
        push(Math.floor(n.seed * 97) % BILLOW_VARIANTS, center, radius, rotation, pose, 0, 1, dissolve, 0);
      }
      upload();
    },
  };
}

export type Clouds = ReturnType<typeof createClouds>;
