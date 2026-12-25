/** The part of a rock above the ground, as a dome. Lengths are in m. The position is on the map of the site. */
export interface Rock {
  x: number;
  z: number;
  /** The radius at the ground. */
  r: number;
  /** The height above the ground. */
  top: number;
}

/** A higher rock stops a person and a wheel. */
export const SOLID_ROCK = 0.42;

const CELL = 8;
const ROW = 2 ** 24;

/** Finds the rocks near a point. */
export class RockField {
  private cells = new Map<number, Set<Rock>>();
  private groups = new Map<string, readonly Rock[]>();

  constructor(rocks: readonly Rock[] = []) {
    this.set('', rocks);
  }

  /** Replaces the rocks of one group. */
  set(group: string, rocks: readonly Rock[]): void {
    for (const rock of this.groups.get(group) ?? []) {
      for (const key of keysOf(rock)) {
        const cell = this.cells.get(key);
        cell?.delete(rock);
        if (cell?.size === 0) this.cells.delete(key);
      }
    }
    this.groups.set(group, rocks);
    for (const rock of rocks) {
      for (const key of keysOf(rock)) {
        const cell = this.cells.get(key);
        if (cell) cell.add(rock);
        else this.cells.set(key, new Set([rock]));
      }
    }
  }

  /** The height that small rocks add to the ground. The rocks in `under` count too, for a vehicle that is on top of them. */
  bump(x: number, z: number, under?: ReadonlySet<Rock>): number {
    let height = 0;
    for (const rock of this.cells.get(Math.floor(x / CELL) * ROW + Math.floor(z / CELL)) ?? []) {
      const { x: cx, z: cz, r, top } = rock;
      if (top >= SOLID_ROCK && !under?.has(rock)) continue;
      const d = ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
      if (d < 1) height = Math.max(height, top * Math.sqrt(1 - d));
    }
    return height;
  }

  /** The solid rocks that can touch a circle with a radius of at most 8 m. */
  solid(x: number, z: number): Rock[] {
    const found = new Set<Rock>();
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const rock of this.cells.get((i + di) * ROW + j + dj) ?? []) if (rock.top >= SOLID_ROCK) found.add(rock);
    return [...found];
  }
}

function keysOf(rock: Rock): number[] {
  const [i0, i1, j0, j1] = [rock.x - rock.r, rock.x + rock.r, rock.z - rock.r, rock.z + rock.r].map((v) => Math.floor(v / CELL)) as [number, number, number, number];
  const keys: number[] = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) keys.push(i * ROW + j);
  return keys;
}
