import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { uniform } from 'three/tsl';
import type { NodeMaterial } from 'three/webgpu';
import type { BodyId, GameContext, Quality } from '../core/types';

/** The period in m of the coordinates for surface detail. Each detail period must divide it. */
export const DETAIL_PERIOD = 65536;

/**
 * A sphere with its pole at +Y of the mesh and its origin at that pole. The rings are dense near the pole,
 * so the mesh is fine below the camera when the pole points to the camera.
 */
function capGeometry(radius: number, segments: number, growth: number, maxStep: number): BufferGeometry {
  const angles = [0];
  let theta = 2e-7;
  while (theta < Math.PI - maxStep) {
    angles.push(theta);
    theta += Math.min(theta * growth, maxStep);
  }
  angles.push(Math.PI);
  const columns = segments + 1;
  const positions = new Float32Array(angles.length * columns * 3);
  angles.forEach((t, i) => {
    const ring = radius * Math.sin(t);
    const y = -2 * radius * Math.sin(t / 2) ** 2;
    for (let j = 0; j < columns; j++) {
      const phi = ((j % segments) / segments) * 2 * Math.PI;
      positions.set([ring * Math.cos(phi), y, ring * Math.sin(phi)], (i * columns + j) * 3);
    }
  });
  const indices = new Uint32Array((angles.length - 1) * segments * 6);
  let o = 0;
  for (let i = 0; i < angles.length - 1; i++)
    for (let j = 0; j < segments; j++) {
      const a = i * columns + j;
      const b = a + columns;
      indices.set([a, a + 1, b, a + 1, b + 1, b], o);
      o += 6;
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

const UP = new Vector3(0, 1, 0);

const detailed = (radius: number, quality: Quality) => (quality === 'low' ? capGeometry(radius, 256, 0.06, 0.02) : capGeometry(radius, 512, 0.035, 0.012));
/** For a globe that is only a few pixels wide. */
const simple = (radius: number) => capGeometry(radius, 48, 0.3, 0.1);

/** The geometries with the radius 1, which the shared globes use. */
const shared = new Map<string, BufferGeometry>();

function sharedGeometry(key: string, make: () => BufferGeometry): BufferGeometry {
  const geometry = shared.get(key) ?? make();
  shared.set(key, geometry);
  return geometry;
}

/** The camera and the frame of one body, for its shaders. */
export function createBodyFrame() {
  return {
    /** Height of the camera above the drawn surface in m. */
    height: uniform(1),
    meshToBody: uniform(new Matrix3()),
    /** The camera position in the body-fixed frame in km. */
    camera: uniform(new Vector3()),
    /** The unit vector from the center to the camera in the body-fixed frame. */
    nadir: uniform(new Vector3()),
    sun: uniform(new Vector3()),
    /** The point below the camera in the body-fixed frame in m, modulo `DETAIL_PERIOD`. */
    detailOffset: uniform(new Vector3()),
    /** World to body-fixed. */
    toBody: new Quaternion(),
    center: new Vector3(),
    /** The camera relative to the center in the world frame. */
    fromCenter: new Vector3(),
    altitude: 0,
  };
}

export type BodyFrame = ReturnType<typeof createBodyFrame>;

/** Writes a world position as a body-fixed position relative to the center, in km. */
export function toBodyKm(frame: BodyFrame, world: Vector3, out: Vector3): Vector3 {
  return out.copy(world).sub(frame.center).applyQuaternion(frame.toBody).multiplyScalar(0.001);
}

/** The apparent radius in rad below which a globe has a simple shape. */
const DOT_SIZE = 0.004;

/**
 * The globe of a body. With `unit`, the mesh has the radius 1 and the mesh scale gives the size,
 * so the material must multiply `positionLocal` by `radius` to get meters.
 */
export function createGlobe(id: BodyId, quality: Quality, frame: BodyFrame, material: NodeMaterial, radius: number, unit = false) {
  const geometry = unit ? sharedGeometry(quality, () => detailed(1, quality)) : detailed(radius, quality);
  const dot = unit ? sharedGeometry('dot', () => simple(1)) : simple(radius);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = id;
  const up = new Vector3();
  const local = new Vector3();
  const rotation = new Matrix4();
  const turn = new Quaternion();
  const wrap = (v: number) => ((v % DETAIL_PERIOD) + DETAIL_PERIOD) % DETAIL_PERIOD;

  function update(ctx: GameContext) {
    const { time } = ctx.state;
    ctx.ephemeris.position(id, time, frame.center);
    ctx.ephemeris.orientation(id, time, frame.toBody).invert();
    frame.fromCenter.copy(ctx.cameraPosition).sub(frame.center);
    const distance = frame.fromCenter.length();
    up.copy(frame.fromCenter).divideScalar(distance);
    frame.altitude = distance - radius;
    mesh.geometry = radius / distance < DOT_SIZE ? dot : geometry;
    const sink = Math.min(Math.max(frame.altitude * 2e-4, 0.3), 3);
    const height = Math.max(frame.altitude + sink, 0.4);
    frame.height.value = height;

    mesh.quaternion.setFromUnitVectors(UP, up);
    ctx.toRender(local.copy(up).multiplyScalar(radius - sink).add(frame.center), mesh.position);
    mesh.scale.setScalar(unit ? radius - sink : (radius - sink) / radius);

    frame.meshToBody.value.setFromMatrix4(rotation.makeRotationFromQuaternion(turn.copy(frame.toBody).multiply(mesh.quaternion)));
    frame.nadir.value.copy(up).applyQuaternion(frame.toBody);
    frame.camera.value.copy(frame.nadir.value).multiplyScalar((radius + height) * 0.001);
    const offset = local.copy(frame.nadir.value).multiplyScalar(radius);
    frame.detailOffset.value.set(wrap(offset.x), wrap(offset.y), wrap(offset.z));
    frame.sun.value.copy(frame.center).negate().normalize().applyQuaternion(frame.toBody);
  }

  return { mesh, update };
}
