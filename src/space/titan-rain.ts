/** The methane rain around the camera near the ground of Titan. */
import { DoubleSide, InstancedMesh, PlaneGeometry, Vector3 } from 'three';
import { cross, dot, float, Fn, hash, instanceIndex, length, max, mod, normalize, positionGeometry, smoothstep, uniform, uv, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { GameContext } from '../core/types';
import { TITAN_RAIN, titanRain } from './activity';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import type { Vec3 } from './shading';

/** The side in m of the cube of drops around the camera. It must divide `DETAIL_PERIOD`. */
const BOX = 16;
/** The altitudes in m between which the rain fades out. The clouds that make it are higher. */
const FADE = [600, 1500] as const;

/** `light` is the radiance of the sky, which the drops mirror. */
export function createTitanRain(ctx: GameContext, parts: PlanetParts, light: Vec3) {
  const { frame, pixelAngle } = parts;
  const count = ctx.quality === 'low' ? 1000 : 2800;
  const strength = uniform(0);
  /** The camera in the cube of drops, and how far the drops fell. */
  const offset = uniform(new Vector3());
  const fall = uniform(0);
  const altitude = uniform(0);

  const corner = positionGeometry.xy;
  const id = float(instanceIndex);
  const seed = vec3(hash(instanceIndex), hash(instanceIndex.add(count)), hash(instanceIndex.add(count * 2)));
  const down = frame.nadir.negate();
  const center = mod(seed.mul(BOX).add(down.mul(fall)).sub(offset), BOX).sub(BOX / 2);
  const distance = length(center);
  // A drop that is smaller than a pixel becomes one pixel wide and weaker.
  const pixel = distance.mul(pixelAngle);
  const width = max(float(TITAN_RAIN.size), pixel);
  const across = normalize(cross(down, center));

  const material = new NodeMaterial();
  material.positionNode = center.add(across.mul(corner.x.mul(width))).add(down.mul(corner.y.mul(width.add(TITAN_RAIN.speed / 30))));
  material.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(2);
    const shape = smoothstep(1, 0.3, length(p));
    const thin = float(TITAN_RAIN.size).div(width);
    const near = smoothstep(0.6, 1.6, distance).mul(smoothstep(BOX * 0.5, BOX * 0.3, distance));
    const above = smoothstep(0, 0.3, dot(center, frame.nadir).add(altitude));
    const show = id.div(count).lessThan(strength).select(float(1), float(0));
    return vec4(light.mul(1.85), shape.mul(thin).mul(near).mul(above).mul(show).mul(0.75));
  })();
  material.side = DoubleSide;
  material.transparent = true;
  material.depthWrite = false;

  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, count);
  mesh.name = 'titan rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;

  const wrap = (v: number) => ((v % BOX) + BOX) % BOX;
  let last = 0;
  return {
    mesh,
    update() {
      const { state } = ctx;
      const height = frame.fromCenter.length() - BODIES.titan.radius;
      // Inside the cabin, there is no rain.
      const cabin = state.view === 'first-person' && state.phase !== 'surface';
      const low = 1 - Math.min(Math.max((height - FADE[0]) / (FADE[1] - FADE[0]), 0), 1);
      strength.value = cabin ? 0 : titanRain(state.time) * low;
      mesh.visible = strength.value > 0;
      // The drops stop when the game stops, and they do not run faster with fast time.
      fall.value = (fall.value + Math.min(Math.max(state.time - last, 0), 0.05) * TITAN_RAIN.speed) % BOX;
      last = state.time;
      if (!mesh.visible) return;
      const { nadir, detailOffset, toBody } = frame;
      offset.value.copy(detailOffset.value).addScaledVector(nadir.value, height);
      offset.value.set(wrap(offset.value.x), wrap(offset.value.y), wrap(offset.value.z));
      altitude.value = height;
      // The camera is at the render origin.
      mesh.position.set(0, 0, 0);
      mesh.quaternion.copy(toBody).invert();
    },
  };
}
