/** The orbit of the ship around one body, without the effect of its engines and of other bodies. */
import { Vector3 } from 'three';
import type { BodyData, GameContext } from '../core/types';

export interface Orbit {
  /** The unit vectors of the orbital plane: from the body to the lowest point, and 90° ahead of it. */
  toLowest: Vector3;
  ahead: Vector3;
  /** 0 is a circle. From 1, the ship does not come back. */
  eccentricity: number;
  /** The distances in m from the center of the body. `highest` is `Infinity` when the ship does not come back. */
  lowest: number;
  highest: number;
  /** The distance in m from the center to the ship. */
  distance: number;
  /** The angle in rad from the lowest point to the ship. It is from -π to π, and it is negative before the lowest point. */
  angle: number;
  mu: number;
}

/** `position` and `velocity` are relative to the body. A vertical fall gets a very small sideways speed. */
export function orbitOf(position: Vector3, velocity: Vector3, mu: number): Orbit {
  const distance = position.length();
  const outward = position.clone().divideScalar(distance);
  const sideways = velocity.clone().projectOnPlane(outward);
  const least = 1e-3 * Math.sqrt(mu / distance);
  const motion = velocity.clone();
  if (sideways.length() < least) {
    const side = new Vector3(0, 1, 0).cross(outward);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    motion.sub(sideways).add(side.setLength(least));
  }
  const momentum = new Vector3().crossVectors(position, motion);
  const normal = momentum.clone().normalize();
  const parameter = momentum.lengthSq() / mu;
  const shape = new Vector3().crossVectors(motion, momentum).divideScalar(mu).sub(outward).projectOnPlane(normal);
  const eccentricity = shape.length();
  const toLowest = eccentricity > 1e-6 ? shape.divideScalar(eccentricity) : outward.clone();
  const ahead = new Vector3().crossVectors(normal, toLowest);
  return {
    toLowest, ahead, eccentricity, distance, mu,
    lowest: parameter / (1 + eccentricity),
    highest: eccentricity < 1 ? parameter / (1 - eccentricity) : Infinity,
    angle: Math.atan2(outward.dot(ahead), outward.dot(toLowest)),
  };
}

/** The angle from the lowest point at which the orbit has this distance from the center, from 0 to π. */
function angleAt({ lowest, eccentricity: e }: Orbit, distance: number): number {
  return Math.acos(Math.max(-1, Math.min(1, ((lowest * (1 + e)) / distance - 1) / e)));
}

/** True when the ship reaches `radius` from outside, without engines. */
export function willReach(orbit: Orbit, radius: number): boolean {
  if (orbit.lowest >= radius) return false;
  return orbit.eccentricity < 1 ? orbit.highest > radius : orbit.angle < 0;
}

/** The time in s from the lowest point to an angle. It is negative before the lowest point. */
function timeFromLowest({ lowest, eccentricity: e, mu }: Orbit, angle: number): number {
  const half = Math.sqrt(Math.abs((1 - e) / (1 + e))) * Math.tan(angle / 2);
  const size = lowest / Math.max(Math.abs(1 - e), 1e-9);
  const pace = Math.sqrt(size ** 3 / mu);
  if (e < 1) {
    const x = 2 * Math.atan(half);
    return pace * (x - e * Math.sin(x));
  }
  const x = 2 * Math.atanh(Math.max(-1 + 1e-12, Math.min(1 - 1e-12, half)));
  return pace * (e * Math.sinh(x) - x);
}

/** The time in s of one turn around the body. It is `Infinity` when the ship does not come back. */
export function orbitPeriod({ lowest, eccentricity: e, mu }: Orbit): number {
  return e < 1 ? 2 * Math.PI * Math.sqrt((lowest / (1 - e)) ** 3 / mu) : Infinity;
}

/** The time in s until the ship falls to `radius`, or `null` when it does not. */
export function timeToReach(orbit: Orbit, radius: number): number | null {
  if (!willReach(orbit, radius)) return null;
  const time = timeFromLowest(orbit, -angleAt(orbit, radius)) - timeFromLowest(orbit, orbit.angle);
  if (time >= 0 || orbit.eccentricity >= 1) return Math.max(time, 0);
  return time + orbitPeriod(orbit);
}

/** Points of the orbit in its plane, in m, with X to the lowest point. The part below `ground` and the part above `limit` are absent. */
export function orbitPath(orbit: Orbit, ground: number, limit: number, count = 160): { x: number; y: number }[] {
  const { eccentricity: e, lowest, highest } = orbit;
  const at = (angle: number) => {
    const r = (lowest * (1 + e)) / (1 + e * Math.cos(angle));
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  };
  const range = (from: number, to: number) => Array.from({ length: count + 1 }, (_, i) => at(from + ((to - from) * i) / count));
  const start = lowest < ground ? angleAt(orbit, ground) : 0;
  if (highest <= limit) {
    if (lowest >= ground) return range(-Math.PI, Math.PI);
    return highest <= ground ? [] : range(start, 2 * Math.PI - start);
  }
  const end = angleAt(orbit, limit);
  if (lowest >= ground) return range(-end, end);
  return orbit.angle < 0 ? range(-end, -start) : range(start, end);
}

export type OrbitStatus = 'stable' | 'impact' | 'air' | 'leaving' | 'guided';

/** The text for a path into a body without a solid surface, or `null` for all other orbits. */
export function sinkTitle(body: Pick<BodyData, 'kind' | 'radius' | 'hasSolidSurface'>, orbit: Orbit, status: OrbitStatus): string | null {
  if (status !== 'air' || body.hasSolidSurface || !willReach(orbit, body.radius)) return null;
  return body.kind === 'star' ? 'Falls into the Sun' : 'Enters clouds';
}

export interface OrbitLimits {
  radius: number;
  /** False for a body without a solid surface. An orbit that reaches `radius` then goes into its gas. */
  solid?: boolean;
  /** The distance in m from the center to the top of the atmosphere. This is `radius` when there is no atmosphere. */
  air: number;
  /** The distance in m from the center at which a different body becomes more important. */
  influence: number;
}

/** `guided` is true when the autopilot changes the orbit with the engines. */
export function orbitStatus(orbit: Orbit, { radius, air, influence, solid = true }: OrbitLimits, guided: boolean): OrbitStatus {
  if (guided) return 'guided';
  if (willReach(orbit, radius)) return orbit.highest > influence && orbit.angle > 0 ? 'leaving' : solid ? 'impact' : 'air';
  if (orbit.highest > influence) return 'leaving';
  return orbit.lowest < air ? 'air' : 'stable';
}

/** An orbit is important up to this distance from the center of a body, in radii of the body. */
const NEAR = 30;
const GUIDED = new Set(['transfer', 'landing', 'ascent', 'hold']);

/** A body is the reference body up to this distance from its center at least, in radii of the body. */
const LEAST_INFLUENCE = 3;

/**
 * True when the autopilot holds an orbit that the gravity of the body cannot hold: a coasting ship with this velocity leaves.
 * This occurs at a very small moon.
 */
export function isHeldOrbit(autopilot: string, orbit: Orbit): boolean {
  return autopilot === 'orbit' && orbit.eccentricity >= 1;
}

/**
 * The orbit of the ship around its reference body, or `null` when the ship is far from that body.
 * For a held orbit, `orbit` is the circle through the ship, and `held` is the time of one turn in s. `held` is `null` for all other orbits.
 */
export function shipOrbit({ state, bodies, ephemeris }: GameContext) {
  const { ship, time } = state;
  const body = bodies[ship.referenceBody];
  const center = ephemeris.position(body.id, time, new Vector3());
  const position = ship.position.clone().sub(center);
  if (position.length() > NEAR * body.radius) return null;
  const velocity = ship.velocity.clone().sub(ephemeris.velocity(body.id, time, new Vector3()));
  let orbit = orbitOf(position, velocity, body.mu);
  let held: number | null = null;
  if (isHeldOrbit(ship.autopilot, orbit)) {
    const sideways = velocity.clone().projectOnPlane(position.clone().normalize());
    held = (2 * Math.PI * position.length()) / sideways.length();
    orbit = orbitOf(position, sideways.setLength(Math.sqrt(body.mu / position.length())), body.mu);
  }
  const parent = body.parent && bodies[body.parent];
  const influence = parent ? Math.max(ephemeris.position(parent.id, time, new Vector3()).distanceTo(center) * (body.mu / parent.mu) ** 0.4, LEAST_INFLUENCE * body.radius) : Infinity;
  const air = body.radius + (body.atmosphere?.top ?? 0);
  return { body, center, position, velocity, orbit, held, air, status: orbitStatus(orbit, { radius: body.radius, air, influence, solid: body.hasSolidSurface }, held !== null || GUIDED.has(ship.autopilot)) };
}
