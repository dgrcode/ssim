/** The part of a rock above the ground, as a dome. Lengths are in m. */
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

/** Finds the rocks near a point. */
export class RockField {
  private cells = new Map<number, Rock[]>();

  constructor(rocks: Rock[]) {
    for (const rock of rocks) {
      const [i0, i1, j0, j1] = [rock.x - rock.r, rock.x + rock.r, rock.z - rock.r, rock.z + rock.r].map((v) => Math.floor(v / CELL)) as [number, number, number, number];
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.cell(i, j, true).push(rock);
    }
  }

  private cell(i: number, j: number, create = false): Rock[] {
    const key = i * 65536 + j;
    let rocks = this.cells.get(key);
    if (!rocks) {
      rocks = [];
      if (create) this.cells.set(key, rocks);
    }
    return rocks;
  }

  /** The height that small rocks add to the ground. The rocks in `under` count too, for a vehicle that is on top of them. */
  bump(x: number, z: number, under?: ReadonlySet<Rock>): number {
    let height = 0;
    for (const rock of this.cell(Math.floor(x / CELL), Math.floor(z / CELL))) {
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
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const rock of this.cell(i + di, j + dj)) if (rock.top >= SOLID_ROCK) found.add(rock);
    return [...found];
  }
}
