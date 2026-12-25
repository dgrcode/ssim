/** The height maps for the hill shadows of a body whose ground comes from a formula. This file has no graphics code, so a worker can use it. */
import type { MoonId } from '../core/moons';
import type { BodyId } from '../core/types';
import type { HeightLayer } from './moon-field';
import { marsRelief, mercuryRelief } from './planet-relief';
import { smallExtent, smallRelief } from './small-surface';
import { EXTENT, GROUND_STEP, type Place } from './terrain-height';

/** The far map moves in steps of this length in m. It is a multiple of the cells of all far maps. */
export const FAR_SHADE_STEP = GROUND_STEP * 4;

type Relief = (x: number, z: number, flatRadius: number) => number;

/** The bodies with hill shadows from these maps. The Moon has its own maps. The clouds of Venus and the haze of Titan spread the light, so they have no hill shadows. */
export type ShadedBody = 'mercury' | 'mars' | Exclude<MoonId, 'titan'>;

export const hasHillShade = (body: BodyId): body is ShadedBody => !['sun', 'earth', 'moon', 'venus', 'titan', 'jupiter', 'saturn', 'uranus', 'neptune'].includes(body);

export function shadeRelief(body: ShadedBody): Relief {
  return body === 'mercury' ? mercuryRelief : body === 'mars' ? marsRelief : smallRelief(body);
}

export interface ShadeSize {
  size: number;
  nearCell: number;
  farCell: number;
}

/** The size of the two maps of a body. The far map covers all of the visible ground. */
export function shadeSize(body: ShadedBody, radius: number, low: boolean): ShadeSize {
  const extent = body === 'mercury' || body === 'mars' ? EXTENT : smallExtent(radius);
  const farCell = [6, 9, 18].find((cell) => cell * 512 >= extent) ?? 18;
  return low ? { size: 512, nearCell: 4, farCell: farCell * 2 } : { size: 1024, nearCell: 2, farCell };
}

/** Calculates a height map. It copies the part that `old` has too, when the texels of both maps are at the same places. */
export function fillLayer(relief: Relief, flatRadius: number, size: number, cell: number, center: Place, old: HeightLayer | null): HeightLayer {
  const heights = new Float32Array(size * size);
  const di = old ? (center.x - old.center.x) / cell : NaN;
  const dj = old ? (center.z - old.center.z) / cell : NaN;
  const source = old && old.size === size && old.cell === cell && Number.isInteger(di) && Number.isInteger(dj) ? old.heights : null;
  for (let j = 0; j < size; j++) {
    const z = center.z + (j - size / 2) * cell;
    const row = j + dj;
    const kept = source && row >= 0 && row < size ? source : null;
    for (let i = 0; i < size; i++) {
      const column = i + di;
      heights[j * size + i] = kept && column >= 0 && column < size ? kept[row * size + column]! : relief(center.x + (i - size / 2) * cell, z, flatRadius);
    }
  }
  return { center, size, cell, heights };
}
