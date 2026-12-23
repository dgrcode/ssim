/** Geometry helpers for the vehicle and the launch sites. */
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, Quaternion, Vector2,
  Vector3, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A surface of revolution. u = 0.5 is at local +Z, and v is the height divided by `height`. */
export function lathe(profile: readonly (readonly [number, number])[], height: number, segments = 96): BufferGeometry {
  const geometry = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments, -Math.PI, Math.PI * 2);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, position.getY(i) / height);
  return geometry;
}

/** A curved plate on a surface of revolution. Angles are in rad from local +Z toward +X. */
export function hullPatch(radiusAt: (y: number) => number, angle: number, width: number, y0: number, y1: number, offset: number): BufferGeometry {
  const columns = 12;
  const rows = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = y0 + ((y1 - y0) * j) / rows;
    const r = radiusAt(y) + offset;
    for (let i = 0; i <= columns; i++) {
      const a = angle + width * (i / columns - 0.5);
      positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
      uvs.push((a - angle) * r, y);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i;
      const b = a + columns + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function add<T extends Object3D>(parent: Object3D, child: T, x = 0, y = 0, z = 0): T {
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}

export function mesh(parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const result = add(parent, new Mesh(geometry, material), x, y, z);
  result.castShadow = result.receiveShadow = true;
  return result;
}

export function box(parent: Object3D, material: Material, size: readonly [number, number, number], x: number, y: number, z: number): Mesh {
  return mesh(parent, new BoxGeometry(...size), material, x, y, z);
}

export function cylinder(parent: Object3D, material: Material, radius: number, height: number, x: number, y: number, z: number, segments = 24): Mesh {
  return mesh(parent, new CylinderGeometry(radius, radius, height, segments), material, x, y, z);
}

const Y = new Vector3(0, 1, 0);

/** Places a mesh of unit length along +Y between two points. */
export function stretch(object: Object3D, from: Vector3, to: Vector3): void {
  const direction = to.clone().sub(from);
  const length = direction.length();
  object.position.copy(from).addScaledVector(direction, 0.5);
  object.quaternion.setFromUnitVectors(Y, direction.divideScalar(length));
  object.scale.y = length;
}

/** Collects straight members of a structure and makes one instanced mesh from them. */
export class Beams {
  private readonly matrices: Matrix4[] = [];

  add(from: readonly [number, number, number], to: readonly [number, number, number], thickness: number): this {
    const a = new Vector3(...from);
    const direction = new Vector3(...to).sub(a);
    const length = direction.length();
    const middle = a.addScaledVector(direction, 0.5);
    const rotation = new Quaternion().setFromUnitVectors(Y, direction.divideScalar(length));
    this.matrices.push(new Matrix4().compose(middle, rotation, new Vector3(thickness, length, thickness)));
    return this;
  }

  /** A square lattice mast along +Y. */
  lattice(x: number, z: number, width: number, y0: number, y1: number, bay: number, thickness: number, skip?: (side: number, y: number) => boolean): this {
    const h = width / 2;
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]] as const;
    const bays = Math.round((y1 - y0) / bay);
    for (const [cx, cz] of corners) this.add([x + cx, y0, z + cz], [x + cx, y1, z + cz], thickness);
    for (let i = 0; i <= bays; i++) {
      const y = y0 + ((y1 - y0) * i) / bays;
      const next = y0 + ((y1 - y0) * (i + 1)) / bays;
      for (let side = 0; side < 4; side++) {
        const [ax, az] = corners[side]!;
        const [bx, bz] = corners[(side + 1) % 4]!;
        if (skip?.(side, y)) continue;
        this.add([x + ax, y, z + az], [x + bx, y, z + bz], thickness * 0.55);
        if (i === bays) continue;
        const flip = i % 2 === 0;
        this.add([x + (flip ? ax : bx), y, z + (flip ? az : bz)], [x + (flip ? bx : ax), next, z + (flip ? bz : az)], thickness * 0.4);
      }
    }
    return this;
  }

  build(parent: Object3D, material: Material): InstancedMesh {
    const result = new InstancedMesh(new BoxGeometry(1, 1, 1), material, this.matrices.length);
    this.matrices.forEach((m, i) => result.setMatrixAt(i, m));
    result.computeBoundingSphere();
    result.castShadow = result.receiveShadow = true;
    parent.add(result);
    return result;
  }
}

/**
 * Joins the meshes under `root` that have the same material, to decrease the draw calls.
 * The meshes in the `moving` subtrees stay as they are. Instanced meshes stay as they are.
 */
export function mergeByMaterial(root: Object3D, moving: readonly Object3D[] = []): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const found = new Map<Material, Mesh[]>();
  const visit = (object: Object3D) => {
    if (moving.includes(object)) return;
    if (object instanceof Mesh && !(object instanceof InstancedMesh)) {
      const material = object.material as Material;
      found.set(material, [...(found.get(material) ?? []), object]);
    }
    object.children.forEach(visit);
  };
  visit(root);
  for (const [material, meshes] of found) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => {
      const part = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      return part.applyMatrix4(inverse.clone().multiply(m.matrixWorld));
    });
    const merged = mergeGeometries(parts);
    if (!merged) continue;
    for (const m of meshes) {
      for (const child of [...m.children]) root.attach(child);
      m.removeFromParent();
    }
    mesh(root, merged, material);
  }
}
