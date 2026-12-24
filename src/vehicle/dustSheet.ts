/** The flat sheet of dust that an engine blows away from a body without an atmosphere. */
import { CircleGeometry, Mesh } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { atan, length, mx_noise_float, positionLocal, smoothstep, uniform, vec3 } from 'three/tsl';

const RADIUS = 130;

/** `tint` is the color of the dust relative to the dust of the Moon. */
export function createDustSheet(tint: readonly [number, number, number] = [1, 1, 1]) {
  const strength = uniform(0);
  const time = uniform(0);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const distance = length(positionLocal.xz);
  const angle = atan(positionLocal.z, positionLocal.x);
  const around = vec3(angle.cos().mul(22), angle.sin().mul(22), distance.mul(0.07).sub(time.mul(5)));
  const streaks = mx_noise_float(around).add(mx_noise_float(around.mul(vec3(2.7, 2.7, 1.8))).mul(0.6));
  const fade = smoothstep(2, 14, distance).mul(smoothstep(RADIUS * 0.25, RADIUS, distance).oneMinus());
  material.colorNode = vec3(0.3, 0.28, 0.25).add(streaks.mul(0.08)).mul(vec3(...tint));
  material.opacityNode = smoothstep(-0.2, 0.9, streaks).mul(fade).mul(strength).mul(0.8);
  const mesh = new Mesh(new CircleGeometry(RADIUS, 96).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 4;
  mesh.visible = false;
  return {
    mesh,
    set(x: number, z: number, value: number, seconds: number): void {
      mesh.visible = value > 0.01;
      mesh.position.set(x, 0.35, z);
      strength.value = value;
      time.value = seconds % 100;
    },
  };
}
