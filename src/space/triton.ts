/** The dark nitrogen geysers of Triton: columns, the clouds that drift from them, and the shadows of these clouds. */
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, Quaternion, Vector3, type Data3DTexture } from 'three';
import { attribute, cross, dot, exp, float, Fn, max, normalize, positionLocal, smoothstep, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { GameContext } from '../core/types';
import { directionOf, GEYSER, TRITON_GEYSERS, type Geyser } from './activity';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import { SUN_IRRADIANCE as E, type Float, type Vec3 } from './shading';

const R = BODIES.triton.radius * 0.001;
/** The albedo of the dark dust in the plumes. */
const DUST = vec3(0.075, 0.062, 0.055);
/** The part of the background that the densest part of a cloud hides. */
const COVER = 0.8;
/** The distance in m at which the geysers start to show, and at which they are complete. */
const FADE = [3.0e7, 1.2e7] as const;

/** The half width in km of a cloud at `s` km downwind. */
const spread = (s: number) => 0.9 + s * 0.055;

/** The directions at a vent: downwind (to the west) and across the cloud. */
function axes(geyser: Geyser) {
  const vent = directionOf(geyser);
  const west = new Vector3(0, 1, 0).cross(vent).normalize().negate();
  const side = new Vector3().crossVectors(vent, west);
  return { vent, west, side };
}

/** The density of a cloud at `s` km downwind and `q` km from its middle line, from 0 to 1. */
function cloud(noise: Data3DTexture, s: Float, q: Float, tail: number): Float {
  const width = s.mul(0.055).add(0.9);
  const wave = texture3D(noise, vec3(s.div(37), q.div(9), float(tail * 0.013))).level(float(0)).a;
  const fine = texture3D(noise, vec3(s.div(23), q.div(5), 0.4)).level(float(0)).a;
  const across = exp(q.div(width).add(wave.sub(0.5).mul(1.4)).pow(2).negate());
  const along = smoothstep(-0.5, 1.5, s).mul(smoothstep(tail, tail * 0.45, s));
  return across.mul(along).mul(wave.add(fine).mul(0.55).add(0.45)).clamp(0, 1);
}

/** The part of the sunlight that the clouds keep from the ground at the surface direction `n`. */
export function geyserShadow(noise: Data3DTexture, n: Vec3, sun: Vec3): Float {
  // The point of the cloud layer on the line from the ground to the Sun.
  const above = normalize(n.add(sun.mul(GEYSER.height / R).div(max(dot(n, sun), 0.2))));
  let shadow: Float = float(0);
  for (const geyser of TRITON_GEYSERS) {
    const { vent, west, side } = axes(geyser);
    const away = above.sub(vec3(vent)).mul(R);
    const near = smoothstep(geyser.tail * 1.3, geyser.tail, away.length());
    shadow = shadow.add(cloud(noise, dot(away, vec3(west)), dot(away, vec3(side)), geyser.tail).mul(near));
  }
  return shadow.clamp(0, 1).mul(COVER * 0.7);
}

/** A strip of triangles between the points of two edges. `point` gives a position in km and two values for the shader. */
function strip(count: number, point: (t: number, edge: number) => [Vector3, number, number]): BufferGeometry {
  const positions = new Float32Array((count + 1) * 2 * 3);
  const values = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];
  for (let i = 0; i <= count; i++) {
    for (let edge = 0; edge < 2; edge++) {
      const [p, a, b] = point(i / count, edge * 2 - 1);
      positions.set([p.x * 1000, p.y * 1000, p.z * 1000], (i * 2 + edge) * 3);
      values.set([a, b], (i * 2 + edge) * 2);
    }
    if (i < count) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aPlume', new BufferAttribute(values, 2));
  geometry.setIndex(indices);
  return geometry;
}

export function createTritonGeysers(parts: PlanetParts) {
  const { noise, frame, pixelAngle } = parts;
  const strength = uniform(0);
  const dust = (alpha: Float) => {
    const lit = max(dot(normalize(frame.camera), frame.sun), 0).mul(0.8).add(0.2);
    return vec4(DUST.mul(lit.mul(E / Math.PI)), alpha.mul(strength));
  };
  const values = attribute<'vec2'>('aPlume', 'vec2');
  /** The camera relative to each vent, in the body-fixed frame in m. */
  const eyes: { eye: ReturnType<typeof uniform<'vec3', Vector3>>; base: Vector3 }[] = [];

  const meshes = TRITON_GEYSERS.flatMap((geyser) => {
    const { vent, west, side } = axes(geyser);
    const base = vent.clone().multiplyScalar(R);
    /** The place in km, relative to the vent, at `s` km downwind, `q` km across, and `h` km up. */
    const at = (s: number, q: number, h: number) =>
      vent.clone().addScaledVector(west, s / R).addScaledVector(side, q / R).normalize().multiplyScalar(R + h).sub(base);

    const top = new NodeMaterial();
    const eye = uniform(new Vector3());
    eyes.push({ eye, base });
    top.fragmentNode = Fn(() => {
      // The sheet has no thickness, so it fades when the camera looks along it.
      const flat = smoothstep(0, 0.07, dot(normalize(positionLocal.sub(eye)), vec3(vent)).abs());
      return dust(cloud(noise, values.x, values.y, geyser.tail).mul(COVER).mul(flat));
    })();
    const tail = strip(64, (t, edge) => {
      const s = -1 + t * (geyser.tail + 1);
      const q = edge * spread(Math.max(s, 0)) * 2.4;
      return [at(s, q, GEYSER.height), s, q];
    });

    const column = new NodeMaterial();
    // The strip turns to the camera, and is not narrower than one pixel.
    const up = attribute<'vec2'>('aPlume', 'vec2');
    const away = positionLocal.sub(eye);
    const width = max(float(GEYSER.radius * 2000), away.length().mul(pixelAngle).mul(1.4));
    column.positionNode = positionLocal.add(normalize(cross(vec3(vent), away)).mul(up.y.mul(width.mul(0.5))));
    column.fragmentNode = Fn(() => {
      const across = smoothstep(1, 0.2, up.y.abs());
      const wisps = texture3D(noise, vec3(up.x.mul(0.45), up.y.mul(0.06), 0.7)).level(float(0)).a.mul(0.5).add(0.6);
      const thin = float(GEYSER.radius * 2000).div(width).sqrt();
      return dust(across.mul(wisps).mul(thin).mul(smoothstep(0, 0.08, up.x)).mul(0.9).clamp(0, 1));
    })();
    const pillar = strip(16, (t, edge) => {
      // The wind bends the top of the column.
      return [at(1.6 * t ** 5, 0, GEYSER.height * t), t, edge];
    });

    return [new Mesh(tail, top), new Mesh(pillar, column)].map((mesh, i) => {
      const material = mesh.material;
      material.side = DoubleSide;
      material.transparent = true;
      material.depthWrite = false;
      mesh.name = `triton ${geyser.name} ${i === 0 ? 'cloud' : 'column'}`;
      mesh.renderOrder = 2;
      mesh.userData.base = base;
      return mesh;
    });
  });

  const orientation = new Quaternion();
  const world = new Vector3();
  return {
    meshes,
    update(ctx: GameContext) {
      orientation.copy(frame.toBody).invert();
      for (const { eye, base } of eyes) eye.value.copy(ctx.cameraPosition).sub(frame.center).applyQuaternion(frame.toBody).addScaledVector(base, -1000);
      for (const mesh of meshes) {
        world.copy(mesh.userData.base as Vector3).multiplyScalar(1000).applyQuaternion(orientation).add(frame.center);
        const t = Math.min(Math.max((FADE[0] - world.distanceTo(ctx.cameraPosition)) / (FADE[0] - FADE[1]), 0), 1);
        strength.value = t * t * (3 - 2 * t);
        mesh.visible = strength.value > 0;
        ctx.toRender(world, mesh.position);
        mesh.quaternion.copy(orientation);
      }
    },
  };
}

