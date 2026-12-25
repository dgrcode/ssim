/** Which objects get a mark, and which marks go when they are too close together. */
import type { BodyData, BodyId } from '../core/types';
import { systemOf } from './targets';

/** A moon gets a mark only as the target, or while the ship is in its system. All other bodies can have a mark. */
export function canHaveMark(id: BodyId, bodies: Record<BodyId, BodyData>, target: BodyId | null, reference: BodyId): boolean {
  return bodies[id].kind !== 'moon' || id === target || systemOf(id, bodies) === systemOf(reference, bodies);
}

/**
 * The important objects, the first one first. They keep their marks, and they have an edge arrow when they are out of view.
 * `ship`, `booster`, and `direction` are the ids of the marks that are not bodies.
 */
export function importantMarks(bodies: Record<BodyId, BodyData>, target: BodyId | null, reference: BodyId): string[] {
  const list = [target, 'direction', 'ship', 'booster', reference, bodies[reference].parent, 'sun', 'earth', reference === 'earth' ? 'moon' : null];
  return [...new Set(list.filter((id): id is NonNullable<typeof id> => id !== null))];
}

export interface MarkPlace {
  id: string;
  x: number;
  y: number;
  onScreen: boolean;
  /** The angle from the center of the object to its edge in rad. */
  apparent: number;
  /** In m. */
  distance: number;
}

/** A mark of the last picture counts as this much larger, so that two similar marks do not change places again and again. */
const KEEP_SIZE = 1.3;
/** The least distance in px between a new minor mark and a more important mark. A minor mark that shows stays down to the lower value. */
export const CROWD_NEW = 30;
export const CROWD_KEEP = 20;

/**
 * The marks in the order of their importance: the important ones, then by apparent size, then by distance.
 * A minor mark on the screen that is too close to a mark before it is absent. `last` has the ids of the last picture.
 */
export function chooseMarks<T extends MarkPlace>(marks: readonly T[], important: readonly string[], last: ReadonlySet<string>): T[] {
  const rank = (m: MarkPlace) => {
    const at = important.indexOf(m.id);
    return at < 0 ? important.length : at;
  };
  const size = (m: MarkPlace) => m.apparent * (last.has(m.id) ? KEEP_SIZE : 1);
  const taken: T[] = [];
  return [...marks]
    .sort((a, b) => rank(a) - rank(b) || size(b) - size(a) || a.distance - b.distance)
    .filter((mark) => {
      const room = last.has(mark.id) ? CROWD_KEEP : CROWD_NEW;
      if (rank(mark) === important.length && mark.onScreen && taken.some((t) => Math.hypot(t.x - mark.x, t.y - mark.y) < room)) return false;
      if (mark.onScreen) taken.push(mark);
      return true;
    });
}
