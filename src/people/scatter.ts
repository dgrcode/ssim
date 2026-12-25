import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { seeded } from './look';
import { RockField, type Rock } from './rock-field';
import { hash2, type Place } from './terrain-height';

/** Tiles along one side of the square around the player. */
const TILES = 9;
/** The number of tiles that get new objects in one frame. */
const TILES_PER_FRAME = 6;
const UP = new Vector3(0, 1, 0);
const EMPTY = new Matrix4().makeScale(0, 0, 0);

/** One object on the ground. */
export interface Item {
  /** The scale of the geometry. */
  size: readonly [number, number, number];
  /** The angle around the vertical axis in rad. */
  turn: number;
  /** The height in m of the middle above the ground. */
  rise: number;
  /** A factor on the color, or the two values of the attribute `look`. */
  look: number | readonly [number, number];
  /** The part of the object that a person and a wheel touch. */
  rock?: { r: number; top: number };
}

/** Objects of one kind. They are the same each time that the player comes back to a place. */
export interface Kind {
  geometry: BufferGeometry;
  material: Material;
  /** The number of objects in the square around the player. */
  count: number;
  /** Half of the width in m of that square. */
  reach: number;
  seed: number;
  castShadow?: boolean;
  /** Gives the object at a map position, or `null` when the place stays empty. */
  make(x: number, z: number, random: () => number): Item | null;
}

/** The tiles in the order of their distance from the middle tile. */
const ORDER = Array.from({ length: TILES * TILES }, (_, n) => [(n % TILES) - (TILES - 1) / 2, Math.floor(n / TILES) - (TILES - 1) / 2] as const)
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const wrap = (v: number) => ((v % TILES) + TILES) % TILES;

/** Objects of one kind around the player, in square tiles. A tile that comes near takes the place of a tile that is far. */
class Tiles {
  readonly mesh: InstancedMesh;
  private readonly width: number;
  private readonly each: number;
  private readonly filled: string[] = Array.from({ length: TILES * TILES }, () => '');
  private readonly look: InstancedBufferAttribute | null = null;

  constructor(private kind: Kind, private field: RockField, looks: boolean) {
    this.width = (kind.reach * 2) / TILES;
    this.each = Math.max(1, Math.round(kind.count / (TILES * TILES)));
    const total = this.each * TILES * TILES;
    this.mesh = new InstancedMesh(kind.geometry, kind.material, total);
    if (looks) {
      this.look = new InstancedBufferAttribute(new Float32Array(total * 2), 2);
      kind.geometry.setAttribute('look', this.look);
    }
    for (let n = 0; n < total; n++) {
      this.mesh.setMatrixAt(n, EMPTY);
      if (!looks) this.mesh.setColorAt(n, new Color(1, 1, 1));
    }
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = kind.castShadow ?? true;
    this.mesh.receiveShadow = true;
  }

  /** Fills at most `limit` tiles that are not correct, and returns how many it filled. */
  update(player: Place, center: Place, height: (x: number, z: number) => number, version: number, limit: number): number {
    const ti = Math.floor(player.x / this.width);
    const tj = Math.floor(player.z / this.width);
    let count = 0;
    for (const [di, dj] of ORDER) {
      if (count >= limit) break;
      const i = ti + di;
      const j = tj + dj;
      const slot = wrap(j) * TILES + wrap(i);
      const name = `${i},${j},${version}`;
      if (this.filled[slot] === name) continue;
      this.fill(slot, i, j, center, height);
      this.filled[slot] = name;
      count++;
    }
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.look) this.look.needsUpdate = true;
      else this.mesh.instanceColor!.needsUpdate = true;
    }
    return count;
  }

  private fill(slot: number, i: number, j: number, center: Place, height: (x: number, z: number) => number) {
    const { kind, mesh, each, width } = this;
    const random = seeded(Math.floor(hash2(i, j, kind.seed) * 4294967295));
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const tint = new Color();
    const rocks: Rock[] = [];
    for (let k = 0; k < each; k++) {
      const n = slot * each + k;
      const x = (i + random()) * width;
      const z = (j + random()) * width;
      const item = kind.make(x, z, random);
      if (!item) {
        mesh.setMatrixAt(n, EMPTY);
        continue;
      }
      turn.setFromAxisAngle(UP, item.turn);
      mesh.setMatrixAt(n, matrix.compose(new Vector3(x - center.x, height(x, z) + item.rise, z - center.z), turn, new Vector3(...item.size)));
      if (typeof item.look === 'number') mesh.setColorAt(n, tint.setScalar(item.look));
      else this.look?.set(item.look, n * 2);
      if (item.rock) rocks.push({ x, z, ...item.rock });
    }
    this.field.set(`${kind.seed}/${slot}`, rocks);
  }
}

/** The loose objects on the ground around the player: rocks, grass, and bushes. */
export class Scatter {
  readonly group = new Group();
  readonly field = new RockField();
  private tiles: Tiles[];
  private version = 0;
  private center: Place = { x: 0, z: 0 };

  /** `looks` is true when the material reads the attribute `look`. `height` gives the ground at a map position. */
  constructor(kinds: Kind[], private height: (x: number, z: number) => number, looks = false) {
    this.tiles = kinds.map((kind) => new Tiles(kind, this.field, looks));
    this.group.add(...this.tiles.map(({ mesh }) => mesh));
    this.update({ x: 0, z: 0 }, Infinity);
  }

  update(player: Place, limit = TILES_PER_FRAME): void {
    let left = limit;
    for (const tiles of this.tiles) left -= tiles.update(player, this.center, this.height, this.version, left);
  }

  /** Follows a new center of the ground. `rise` gives the change of the height at a map position. */
  move(center: Place, rise: (x: number, z: number) => number): void {
    const old = this.center;
    for (const { mesh } of this.tiles) shiftInstances(mesh, old, center, rise);
    this.center = center;
  }

  /** Puts all objects on the ground again, some of them in each frame. */
  settle(): void {
    this.version++;
  }
}

/** Keeps the instances of a mesh at their places when the center of the ground changes. */
export function shiftInstances(mesh: InstancedMesh, old: Place, center: Place, rise: (x: number, z: number) => number): void {
  const { array } = mesh.instanceMatrix;
  for (let n = 0; n < array.length; n += 16) {
    if (array[n + 5] === 0 && array[n] === 0) continue;
    const x = array[n + 12]! + old.x;
    const z = array[n + 14]! + old.z;
    array[n + 12] = x - center.x;
    array[n + 13]! += rise(x, z);
    array[n + 14] = z - center.z;
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export interface RockSpec {
  count: number;
  reach: number;
  seed: number;
  /** Half of the width in m. Most rocks are near the smallest size. */
  min: number;
  max: number;
  /** The part of the sizes that this kind has, from 0 to 1. The default is all sizes. */
  sizes?: readonly [number, number];
  /** The range of the height, relative to the width. */
  flat: readonly [number, number];
  /** The range of the depth, relative to the width. The default is a round rock. */
  depth?: readonly [number, number];
  /** The range of the part of the height by which a rock is above the ground. */
  rise: readonly [number, number];
  geometry: BufferGeometry;
  material: Material;
  /** True when a rock of this size can be at this place. */
  free(x: number, z: number, size: number): boolean;
  look(x: number, z: number, random: () => number): Item['look'];
}

const within = ([low, high]: readonly [number, number], part: number) => low + (high - low) * part;

/** A kind of rock with a range of sizes. */
export function rockKind({ count, reach, seed, min, max, sizes = [0, 1], flat, depth = [1, 1], rise, geometry, material, free, look }: RockSpec): Kind {
  return {
    count: count * (sizes[1] - sizes[0]), reach, seed, geometry, material,
    make(x, z, random) {
      const size = min + (max - min) * within(sizes, random()) ** 3;
      if (!free(x, z, size)) return null;
      const height = size * within(flat, random());
      const long = size * within(depth, random());
      const up = height * within(rise, random());
      const top = up + height * 0.86;
      return {
        size: [size, height, long], turn: random() * Math.PI * 2, rise: up, look: look(x, z, random),
        ...(size > 0.06 && top > 0.03 && { rock: { r: ((size + long) / 2) * 0.86, top } }),
      };
    },
  };
}
