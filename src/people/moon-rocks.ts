import { BufferAttribute, Data3DTexture, FrontSide, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix4, Quaternion, RepeatWrapping, RGBAFormat, Vector3 } from 'three';
import { MeshLambertNodeMaterial, type Node } from 'three/webgpu';
import { attribute, cameraPosition, clamp, float, mix, normalize, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, texture3D, transformNormalToView, vec3, vec4 } from 'three/tsl';
import { terrainShade, terrainSunlight } from '../core/terrainShade';
import { MOON_PAD_RADIUS } from '../vehicle/layout';
import { headlight } from './headlamp';
import { seeded } from './look';
import { lighting } from './materials';
import type { MoonField } from './moon-field';
import { dustColor, dustLight, SHADOW_LIGHT } from './moon-ground';
import { RockField, type Rock } from './rock-field';
import { ROCK_SLOPE, ROCK_TILE, rockShape } from './rock-shape';

/** The light that the sunlit ground reflects to a surface that points down, relative to the color of the surface. */
const GROUND_LIGHT = 0.14;
const UP = new Vector3(0, 1, 0);

/** A group of rocks. Sizes are half of the width in m. */
interface RockClass {
  count: number;
  /** The rocks are in a circle with this radius in m. */
  radius: number;
  /** A larger value puts more rocks near the center. */
  bias: number;
  min: number;
  max: number;
  /** The number of cuts in each edge of the base shape. */
  detail: number;
  seeds: number[];
}

const CLASSES: RockClass[] = [
  { count: 5000, radius: 320, bias: 0.75, min: 0.02, max: 0.2, detail: 1, seeds: [101, 102] },
  { count: 1400, radius: 900, bias: 0.65, min: 0.1, max: 0.55, detail: 2, seeds: [201, 202, 203] },
  { count: 500, radius: 3200, bias: 0.7, min: 0.5, max: 4, detail: 6, seeds: [301, 302, 303, 304, 305] },
];

/** A smooth mesh of one rock with a radius of about 1 m. */
export function rockGeometry(seed: number, detail: number): IcosahedronGeometry {
  const shape = rockShape(seed);
  const geometry = new IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  const normals = new Float32Array(position.count * 3);
  const point = (d: Vector3) => {
    d.normalize();
    return d.multiplyScalar(shape(d.x, d.y, d.z));
  };
  const step = Math.min(0.12, 0.5 / (detail + 1));
  const [d, side, up, a, b] = Array.from({ length: 5 }, () => new Vector3()) as [Vector3, Vector3, Vector3, Vector3, Vector3];
  for (let i = 0; i < position.count; i++) {
    d.fromBufferAttribute(position, i).normalize();
    side.set(-d.z, 0, d.x);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(d, side);
    a.copy(point(a.copy(d).addScaledVector(side, step))).sub(point(b.copy(d).addScaledVector(side, -step)));
    side.copy(a);
    a.copy(point(a.copy(d).addScaledVector(up, step))).sub(point(b.copy(d).addScaledVector(up, -step)));
    side.cross(a).normalize();
    if (side.dot(d) < 0) side.negate();
    normals.set([side.x, side.y, side.z], i * 3);
    point(d);
    position.setXYZ(i, d.x, d.y, d.z);
  }
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  return geometry;
}

function rockMaterial(tile: Uint8Array<ArrayBuffer>) {
  const map = new Data3DTexture(tile, ROCK_TILE, ROCK_TILE, ROCK_TILE);
  map.format = RGBAFormat;
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = map.wrapR = RepeatWrapping;
  map.needsUpdate = true;

  const material = new MeshLambertNodeMaterial();
  material.shadowSide = FrontSide;
  const look = attribute<'vec2'>('look', 'vec2');
  const distance = positionWorld.distance(cameraPosition);
  let slope: Node<'vec3'> = vec3(0);
  let relief: Node<'float'> = float(0);
  for (const [width, strength, shade] of [[2.9, 0.55, 0.5], [0.71, 0.6, 0.6], [0.16, 0.5, 0.5]] as const) {
    const fade = clamp(float((width / ROCK_TILE) * 900).div(distance), 0, 1);
    const sample = texture3D(map, positionLocal.div(width).add(width)).level(float(0));
    slope = slope.add(sample.rgb.mul(2).sub(1).mul(ROCK_SLOPE * strength).mul(fade));
    relief = relief.add(sample.a.sub(0.5).mul(fade).mul(shade));
  }
  const toSite = terrainShade.toSite;
  const turned = (matrix: Node<'mat4'>, v: Node<'vec3'>) => normalize((matrix.mul(vec4(v, 0)) as unknown as Node<'vec4'>).xyz);
  const base = turned(toSite, normalWorld).toVar();
  const stone = normalize(base.sub(slope.sub(base.mul(slope.dot(base)))));
  const dust = smoothstep(0.62, 0.95, stone.y.add(relief.mul(0.5)))
    .mul(0.75)
    .max(smoothstep(0.3, 0, positionGeometry.y.add(relief.mul(0.4))).mul(0.85))
    .toVar();
  const normal = normalize(mix(stone, base, dust.mul(0.6))).toVar();
  material.normalNode = transformNormalToView(normal);
  const color = dustColor(mix(look.y.mul(relief.add(1).clamp(0.55, 1.35)), look.x, dust));
  material.colorNode = vec4(color.mul(dustLight(turned(toSite.transpose(), normal))), 1);
  const fromGround = turned(toSite, terrainShade.sun).y.max(0).mul(normal.y.oneMinus()).mul(terrainSunlight()).mul(GROUND_LIGHT);
  material.emissiveNode = color.mul(lighting.fill.mul(SHADOW_LIGHT).add(fromGround).add(headlight(positionLocal, normal)));
  return material;
}

/** The rocks of the Moon site. `height` gives the ground in the site frame. */
export function moonRocks(field: MoonField, height: (x: number, z: number) => number, lowQuality: boolean): { meshes: InstancedMesh[]; field: RockField } {
  const rocks: Rock[] = [];
  const material = rockMaterial(field.rock);
  const turn = new Quaternion();
  const meshes = CLASSES.flatMap(({ count, radius, bias, min, max, detail, seeds }) =>
    seeds.map((seed) => {
      const random = seeded(seed);
      const total = Math.round((count * (lowQuality ? 0.4 : 1)) / seeds.length);
      const geometry = rockGeometry(seed, lowQuality ? Math.ceil(detail / 2) : detail);
      const look = new Float32Array(total * 2);
      const mesh = new InstancedMesh(geometry, material, total);
      const matrix = new Matrix4();
      for (let n = 0; n < total; n++) {
        const angle = random() * Math.PI * 2;
        const size = min + (max - min) * random() ** 3;
        const clear = MOON_PAD_RADIUS + 4 + size;
        const reach = clear + (radius - clear) * random() ** bias;
        const x = Math.cos(angle) * reach;
        const z = Math.sin(angle) * reach;
        const squash = 0.55 + random() * 0.4;
        turn.setFromAxisAngle(UP, random() * Math.PI * 2);
        const rise = size * squash * (random() * 0.35 - 0.1);
        const depth = size * (0.7 + random() * 0.3);
        matrix.compose(new Vector3(x, height(x, z) + rise, z), turn, new Vector3(size, size * squash, depth));
        if (size > 0.06) rocks.push({ x, z, r: ((size + depth) / 2) * 0.86, top: rise + size * squash * 0.86 });
        mesh.setMatrixAt(n, matrix);
        look.set([field.albedo(x, z), 0.1 + random() * 0.09], n * 2);
      }
      geometry.setAttribute('look', new InstancedBufferAttribute(look, 2));
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    }),
  );
  return { meshes, field: new RockField(rocks) };
}
