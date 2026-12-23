/** The 3D shapes of the smoke billows. */
import { BufferAttribute, IcosahedronGeometry, InterleavedBuffer, InterleavedBufferAttribute, InstancedBufferGeometry, Vector3 } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, noise } from './textures';

export const BILLOW_VARIANTS = 3;

interface Lobe {
  center: Vector3;
  radius: number;
}

/** The surface of a union of balls along the direction `d` from the middle. */
function surface(lobes: readonly Lobe[], d: Vector3, normal: Vector3) {
  let first = 0;
  let second = 0;
  let winner = lobes[0]!;
  for (const lobe of lobes) {
    const along = d.dot(lobe.center);
    const disc = along * along - lobe.center.lengthSq() + lobe.radius * lobe.radius;
    if (disc <= 0) continue;
    const reach = along + Math.sqrt(disc);
    if (reach > first) {
      second = first;
      first = reach;
      winner = lobe;
    } else if (reach > second) second = reach;
  }
  normal.copy(d).multiplyScalar(first).sub(winner.center).normalize().lerp(d, 0.15).normalize();
  const t = Math.min((first - second) / 0.09, 1);
  return { reach: first, open: t * t * (3 - 2 * t) };
}

/** A big ball, medium lobes on it, and small lobes on those. `morph` gives a second pose of the same lobes. */
function lobeSet(seed: number, morph: number): Lobe[] {
  let n = 0;
  const random = (a: number, b: number) => a + hash(seed * 97 + n, ++n * 13) * (b - a);
  const direction = () => {
    const y = random(-1, 1);
    const a = random(0, Math.PI * 2);
    const flat = Math.sqrt(1 - y * y);
    return new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
  };
  const lobes: Lobe[] = [{ center: new Vector3(), radius: 0.66 }];
  const drift = (d: Vector3, i: number) =>
    d.add(new Vector3(Math.sin(i * 2.1 + seed), Math.sin(i * 3.7 + seed * 2), Math.sin(i * 5.3)).multiplyScalar(morph * 0.45)).normalize();
  for (let i = 0; i < 9; i++) {
    const y = 1 - ((i + 0.5) / 9) * 2;
    const a = i * 2.39996 + seed;
    const flat = Math.sqrt(1 - y * y);
    const d = drift(new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat).addScaledVector(direction(), 0.3).normalize(), i);
    const distance = random(0.45, 0.62);
    const radius = random(0.3, 0.46) * (1 + morph * 0.22 * Math.sin(i * 4.3 + seed));
    lobes.push({ center: d.multiplyScalar(distance), radius });
  }
  const base = lobes.slice();
  const normal = new Vector3();
  for (let i = 0; i < 26; i++) {
    const d = drift(direction(), i + 20);
    const radius = random(0.12, 0.21) * (1 + morph * 0.4 * Math.sin(i * 2.9));
    lobes.push({ center: d.multiplyScalar(surface(base, d, normal).reach - radius * 0.5), radius });
  }
  return lobes;
}

/**
 * One billow with a mean radius near 1. The vertex data has two poses, `position` to `normal` and `position2` to `normal2`.
 * `info` holds how open each pose is (0 in a crease) and a noise value for the dissolve.
 */
export function billowGeometry(variant: number): InstancedBufferGeometry {
  const sphere = new IcosahedronGeometry(1, 9);
  sphere.deleteAttribute('uv');
  sphere.deleteAttribute('normal');
  const welded = mergeVertices(sphere);
  const directions = welded.getAttribute('position');
  const poses = [lobeSet(variant + 1, 0), lobeSet(variant + 1, 1)] as const;
  const data = new Float32Array(directions.count * 15);
  const d = new Vector3();
  const normal = new Vector3();
  for (let i = 0; i < directions.count; i++) {
    d.fromBufferAttribute(directions, i).normalize();
    poses.forEach((lobes, pose) => {
      const { reach, open } = surface(lobes, d, normal);
      data.set([d.x * reach, d.y * reach, d.z * reach, normal.x, normal.y, normal.z], i * 15 + pose * 6);
      data[i * 15 + 12 + pose] = open;
    });
    data[i * 15 + 14] = noise(d.x * 3.1 + d.z * 1.7 + variant * 11, d.y * 3.1 - d.z * 2.3);
  }
  const buffer = new InterleavedBuffer(data, 15);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(welded.getIndex() as BufferAttribute);
  ['position', 'normal', 'position2', 'normal2', 'info'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 3, i * 3)));
  return geometry;
}
