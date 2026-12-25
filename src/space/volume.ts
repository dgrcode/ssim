/**
 * Thin clouds of dust, ice, or haze that the camera can see from each side: an ellipsoid around the cloud,
 * and a march along the ray through it. Lengths in the shader are in km in the body-fixed frame.
 */
import { BackSide, CustomBlending, FrontSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, Quaternion, SphereGeometry, Vector3, ZeroFactor } from 'three';
import { cross, dot, float, Fn, fract, If, length, Loop, max, min, normalize, positionLocal, screenCoordinate, smoothstep, sqrt, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { GameContext } from '../core/types';
import type { BodyFrame } from './globe';
import type { Float, Vec3 } from './shading';

export interface Volume {
  name: string;
  frame: BodyFrame;
  /** The radius of the body in km. The ground hides the part of the cloud behind it. */
  ground: number;
  /** The center in km of an ellipsoid that holds the whole cloud, in the body-fixed frame. */
  center: Vector3;
  /** The unit axis of the ellipsoid, and its half sizes in km across and along the axis. */
  axis: Vector3;
  across: number;
  along: number;
  steps: number;
  /** The largest angle in radians between the camera and `center`, seen from the body center, at which the cloud is above the horizon. */
  horizon(cameraDistance: number): number;
  /** The amount of material for each km at a point. The result is not negative. */
  density(point: Vec3): Float;
  /**
   * The radiance that the cloud adds, and the part of the background that it hides.
   * `column` is the integral of `density` along the ray, and `light` is the part of it that the Sun reaches.
   */
  color(column: Float, light: Float, direction: Vec3): { radiance: Vec3; cover: Float };
}

/** The apparent radius in radians at which a cloud starts to show, and at which it is complete. */
const FADE = [0.003, 0.012] as const;

/** A step between 0 and 1 for each pixel, so that the steps of the march make no bands. */
const dither = () => fract(fract(dot(screenCoordinate.xy, vec3(0.06711056, 0.00583715, 0).xy)).mul(52.9829189));

/** The part of the sunlight that reaches a point outside of the body, which casts a round shadow. */
export function inSunlight(point: Vec3, sun: Vec3, ground: number): Float {
  const along = dot(point, sun);
  const side = length(point.sub(sun.mul(along)));
  return max(smoothstep(ground * 0.996, ground * 1.004, side), smoothstep(-ground * 0.02, ground * 0.02, along));
}

export function createVolume(volume: Volume) {
  const { frame, ground, center, axis, across, along, steps } = volume;
  const radius = Math.max(across, along);
  const place = uniform(center.clone());
  const up = uniform(axis);
  /** Changes the ellipsoid into a sphere with the radius 1. */
  const squeeze = (v: Vec3) => {
    const high = dot(v, up);
    return v.sub(up.mul(high)).div(across).add(up.mul(high.div(along)));
  };
  const strength = uniform(1);
  /** The visible fraction of the Sun at the cloud: an eclipse by another body. */
  const sunlight = uniform(1);

  const fragment = Fn(() => {
    const origin = frame.camera;
    const direction = normalize(place.add(positionLocal.mul(0.001)).sub(origin)).toVar();
    const from = squeeze(origin.sub(place)).toVar();
    const to = squeeze(direction).toVar();
    const a = dot(to, to);
    const b = dot(from, to).div(a).toVar();
    const closest = from.sub(to.mul(b));
    const root = sqrt(max(float(1).sub(dot(closest, closest)).div(a), 0)).toVar();
    const start = max(b.negate().sub(root), 0).toVar();
    // The distance to the ground.
    const ahead = dot(origin, direction);
    const miss = length(cross(origin, direction));
    const disc = float(ground - 0.01).sub(miss).mul(float(ground - 0.01).add(miss));
    const hit = ahead.negate().sub(sqrt(max(disc, 0))).toVar();
    const limit = disc.greaterThan(0).and(hit.greaterThan(0)).select(hit, float(1e9));
    const end = min(root.sub(b), limit).toVar();
    const step = max(end.sub(start), 0).div(steps).toVar();
    const offset = dither().toVar();
    const column = float(0).toVar();
    const light = float(0).toVar();
    // The logarithmic depth buffer writes the depth in the fragment shader, so the GPU has no early depth test.
    If(step.greaterThan(0), () => {
      Loop(steps, ({ i }) => {
        const point = origin.add(direction.mul(start.add(step.mul(float(i).add(offset))))).toVar();
        const amount = volume.density(point).mul(step).toVar();
        column.addAssign(amount);
        light.addAssign(amount.mul(inSunlight(point, frame.sun, ground)));
      });
    });
    const { radiance, cover } = volume.color(column, light.mul(sunlight), direction);
    return vec4(radiance.mul(strength), cover.mul(strength));
  })();

  const geometry = new SphereGeometry(1000 * 1.03, 32, 16);
  geometry.scale(across, along, across);
  geometry.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis));
  /** From outside, the front faces pass the depth test only where the ground and the ship do not hide the cloud. */
  const meshes = [FrontSide, BackSide].map((side) => {
    const material = new NodeMaterial();
    material.fragmentNode = fragment;
    material.side = side;
    material.transparent = true;
    material.depthWrite = false;
    material.depthTest = side === FrontSide;
    material.blending = CustomBlending;
    material.blendSrc = OneFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
    // The renderer divides by the frame buffer alpha before tone mapping, so the cloud must keep that alpha.
    material.blendSrcAlpha = ZeroFactor;
    material.blendDstAlpha = OneFactor;
    const mesh = new Mesh(geometry, material);
    mesh.name = volume.name;
    mesh.renderOrder = 2;
    return mesh;
  });

  const group = new Group();
  group.add(...meshes);
  const world = new Vector3();
  const orientation = new Quaternion();
  const eye = new Vector3();

  return {
    meshes,
    center,
    sunlight,
    update(ctx: GameContext) {
      place.value.copy(center);
      orientation.copy(frame.toBody).invert();
      world.copy(center).multiplyScalar(1000).applyQuaternion(orientation).add(frame.center);
      const distance = world.distanceTo(ctx.cameraPosition);
      const apparent = (radius * 1000) / distance;
      const t = Math.min(Math.max((apparent - FADE[0]) / (FADE[1] - FADE[0]), 0), 1);
      strength.value = t * t * (3 - 2 * t);
      // The camera in the squeezed space of the shader.
      eye.copy(ctx.cameraPosition).sub(world).applyQuaternion(frame.toBody);
      const high = eye.dot(axis);
      const inside = Math.hypot(eye.addScaledVector(axis, -high).length() / across, high / along) < 1.08 * 1000;
      // The fragment shader runs also for pixels that the depth test removes, so a hidden cloud is not drawn.
      eye.copy(ctx.cameraPosition).sub(frame.center).applyQuaternion(frame.toBody);
      const hidden = eye.angleTo(center) > volume.horizon(eye.length() * 0.001);
      meshes.forEach((mesh, i) => {
        mesh.visible = !hidden && strength.value > 0 && inside === (i === 1);
        ctx.toRender(world, mesh.position);
        mesh.quaternion.copy(orientation);
      });
    },
  };
}
