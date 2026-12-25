/** The thin blue haze of Pluto, in many layers. It is bright when the Sun is behind it. */
import { BackSide, CustomBlending, Matrix4, Mesh, OneFactor, SphereGeometry, ZeroFactor } from 'three';
import { clamp, dot, exp, float, Fn, length, max, mix, normalize, positionLocal, select, sin, smoothstep, sqrt, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { GameContext } from '../core/types';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import { SUN_IRRADIANCE as E } from './shading';
import { inSunlight } from './volume';

const R = BODIES.pluto.radius * 0.001;
/** The height in km at which the haze gets thinner by the factor e, and the height at which it ends. */
export const PLUTO_HAZE = { scale: 50, top: 300, layers: 11 };
/** The color of the light that the very small grains scatter. */
const BLUE = vec3(0.2, 0.4, 1);

export function createPlutoHaze(parts: PlanetParts) {
  const { frame } = parts;
  const { scale, top, layers } = PLUTO_HAZE;
  const toBody = uniform(new Matrix4().identity());
  const strength = uniform(0);
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(toBody.mul(vec4(positionLocal, 0)).xyz).toVar();
    const camera = frame.camera;
    const distance = length(camera).toVar();
    const rise = dot(camera, direction).div(distance).toVar();
    // The point of the ray that is nearest to the ground.
    const along = max(dot(camera, direction).negate(), 0);
    const nearest = camera.add(direction.mul(along)).toVar();
    const closest = length(nearest).toVar();
    const height = max(closest.sub(R), 0).toVar();
    // A ray from inside the haze that looks up goes through less haze than a ray that only touches it.
    const bend = sqrt(float((2 * scale) / Math.PI).div(closest));
    const open = bend.div(max(rise, 0).add(bend)).mul(mix(float(0.09), float(1), smoothstep(0, 0.2, rise.negate())));
    const limb = height.div(-scale);
    const bands = sin(height.mul((2 * Math.PI) / layers)).mul(0.22).add(sin(height.mul((2 * Math.PI) / (layers * 2.7))).mul(0.18)).mul(smoothstep(0, 40, height)).add(1);
    // A ray to the ground sees only the thin haze above the ground, along a short path.
    const ground = closest.lessThan(R).and(along.greaterThan(0));
    const column = select(ground, float(bend.mul(0.5)).div(clamp(rise.negate(), 0, 1).add(bend)).mul(0.5), exp(limb).mul(open).mul(bands).mul(smoothstep(top, top * 0.6, height)));
    const mu = dot(direction, frame.sun);
    const forward = float(0.51).div(float(1.49).sub(mu.mul(1.4)).pow(1.5));
    const lit = inSunlight(normalize(nearest).mul(max(closest, R)), frame.sun, R);
    const color = mix(BLUE, vec3(0.7, 0.8, 1), smoothstep(0.85, 1, mu).mul(0.6));
    return vec4(color.mul(column.mul(forward.mul(0.2).add(0.012)).mul(lit).mul(E * 0.16).mul(strength)), 0);
  })();
  material.side = BackSide;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = OneFactor;
  // The renderer divides by the frame buffer alpha before tone mapping, so the haze must keep that alpha.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const mesh = new Mesh(new SphereGeometry(1, 96, 48), material);
  mesh.name = 'pluto haze';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    meshes: [mesh],
    update(_ctx: GameContext) {
      // The dome is around the camera and behind the haze, so the globe hides it where the globe is nearer.
      const distance = frame.fromCenter.length();
      const t = Math.min(Math.max(((R * 1000) / distance - 0.004) / 0.008, 0), 1);
      strength.value = t * t * (3 - 2 * t);
      mesh.visible = strength.value > 0;
      mesh.scale.setScalar((distance + (R + top) * 1000) * 1.02);
      toBody.value.makeRotationFromQuaternion(frame.toBody);
    },
  };
}
