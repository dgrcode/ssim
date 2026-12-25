/** The order of the bodies in the target list: the Sun and the planets, and the moons of each planet. */
import type { BodyData, BodyId } from '../core/types';

/** The Sun or a planet, and its moons. */
export interface System {
  head: BodyData;
  moons: BodyData[];
}

/** The id of the Sun or of the planet that a body belongs to. A moon belongs to its parent. */
export function systemOf(id: BodyId, bodies: Record<BodyId, BodyData>): BodyId {
  const { kind, parent } = bodies[id];
  return kind === 'moon' && parent ? parent : id;
}

/** All systems, in the order of the distance from the Sun. The moons are in the order of the distance from their planet. `distance` is in m. */
export function bodySystems(bodies: Record<BodyId, BodyData>, distance: (from: BodyId, to: BodyId) => number): System[] {
  const all = Object.values(bodies);
  const ordered = (list: BodyData[], center: BodyId) =>
    list.map((body) => ({ body, far: body.id === center ? 0 : distance(center, body.id) })).sort((a, b) => a.far - b.far).map(({ body }) => body);
  return ordered(all.filter((body) => body.kind !== 'moon'), 'sun')
    .map((head) => ({ head, moons: ordered(all.filter((body) => body.kind === 'moon' && body.parent === head.id), head.id) }));
}

/**
 * The system whose moons show when the list opens, or `null` when no system shows its moons.
 * A target that is a moon opens its system, so that it is in view. Without that, the system of the ship comes first.
 */
export function openSystem(systems: readonly System[], bodies: Record<BodyId, BodyData>, target: BodyId | null, reference: BodyId): BodyId | null {
  const hasMoons = (id: BodyId) => systems.some((s) => s.head.id === id && s.moons.length > 0);
  if (target && bodies[target].kind === 'moon') return systemOf(target, bodies);
  const home = systemOf(reference, bodies);
  if (hasMoons(home)) return home;
  return target && hasMoons(target) ? target : null;
}
