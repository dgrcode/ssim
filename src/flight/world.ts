import { Quaternion, Vector3 } from 'three';
import type { Site } from '../core/sites';
import { directionFromLatLon } from '../core/sites';
import { HELD_ORBIT_PERIOD } from './config';
import type { BodyData, BodyId, GameContext } from '../core/types';

export const bodyIds = (ctx: GameContext) => Object.keys(ctx.bodies) as BodyId[];

export const bodyPosition = (ctx: GameContext, id: BodyId, time = ctx.state.time) => ctx.ephemeris.position(id, time, new Vector3());
export const bodyVelocity = (ctx: GameContext, id: BodyId, time = ctx.state.time) => ctx.ephemeris.velocity(id, time, new Vector3());
export const bodyOrientation = (ctx: GameContext, id: BodyId, time = ctx.state.time) => ctx.ephemeris.orientation(id, time, new Quaternion());

/** The angular velocity of the rotation of a body, in the world frame. */
export function spinVector(ctx: GameContext, id: BodyId, time = ctx.state.time): Vector3 {
  const delta = bodyOrientation(ctx, id, time + 5).multiply(bodyOrientation(ctx, id, time - 5).invert());
  if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
  const axis = new Vector3(delta.x, delta.y, delta.z);
  const sin = axis.length();
  return sin < 1e-12 ? axis.set(0, 0, 0) : axis.multiplyScalar((2 * Math.atan2(sin, delta.w)) / (sin * 10));
}

const influenceCache = new WeakMap<GameContext, Map<BodyId, { hour: number; radius: number }>>();

/** The speed in rad/s of the circular orbit of the autopilot at `radius` m from the center of a body. */
export function orbitRate(body: BodyData, radius: number): number {
  const held = HELD_ORBIT_PERIOD[body.id];
  return held ? (2 * Math.PI) / held : Math.sqrt(body.mu / radius ** 3);
}

/**
 * The radius of the region in which a body is the reference body: where its gravity is the strongest influence.
 * It is not less than 3 radii. It changes slowly, so it is cached.
 */
export function influenceRadius(ctx: GameContext, id: BodyId): number {
  const body = ctx.bodies[id];
  if (!body.parent) return Infinity;
  const hour = Math.floor(ctx.state.time / 3600);
  let cache = influenceCache.get(ctx);
  if (!cache) influenceCache.set(ctx, (cache = new Map()));
  const known = cache.get(id);
  if (known?.hour === hour) return known.radius;
  const distance = bodyPosition(ctx, id, hour * 3600).distanceTo(bodyPosition(ctx, body.parent, hour * 3600));
  const radius = Math.max(distance * (body.mu / ctx.bodies[body.parent].mu) ** 0.4, 3 * body.radius);
  cache.set(id, { hour, radius });
  return radius;
}

export function referenceBodyAt(ctx: GameContext, position: Vector3): BodyId {
  let best: BodyId = 'sun';
  let bestRadius = Infinity;
  for (const id of bodyIds(ctx)) {
    const radius = influenceRadius(ctx, id);
    if (radius < bestRadius && position.distanceTo(bodyPosition(ctx, id)) < radius) {
      best = id;
      bestRadius = radius;
    }
  }
  return best;
}

/**
 * The gravity at `relative` to the reference body, in the frame that moves with that body.
 * Other bodies act through the difference between their pull at the ship and at the reference body.
 */
export function relativeGravity(ctx: GameContext, reference: BodyId, relative: Vector3, time = ctx.state.time): Vector3 {
  const origin = bodyPosition(ctx, reference, time);
  const out = new Vector3();
  const pull = (from: Vector3, mu: number) => {
    const d = Math.max(from.length(), 1);
    return from.multiplyScalar(-mu / (d * d * d));
  };
  for (const id of bodyIds(ctx)) {
    if (id === reference) {
      out.add(pull(relative.clone(), ctx.bodies[id].mu));
      continue;
    }
    if (reference === 'sun') {
      const from = relative.clone().add(origin).sub(bodyPosition(ctx, id, time));
      if (from.length() < influenceRadius(ctx, id) * 3) out.add(pull(from, ctx.bodies[id].mu));
      continue;
    }
    const toBody = bodyPosition(ctx, id, time).sub(origin);
    out.add(pull(relative.clone().sub(toBody), ctx.bodies[id].mu)).sub(pull(toBody.clone().negate(), ctx.bodies[id].mu));
  }
  return out;
}

/**
 * The lowest altitude that the safety system permits in flight.
 * A body without a solid surface permits about 20% more than the pressure that crushes the ship.
 */
export function floorAltitude(body: BodyData): number {
  if (body.hasSolidSurface) return 200;
  if (body.kind === 'star') return body.radius * 2.6;
  if (!body.atmosphere) return 200;
  return -body.atmosphere.scaleHeight * Math.log(6e6 / body.atmosphere.surfacePressure);
}

export interface LocalFrame {
  /** East, up, and south unit vectors in the body-fixed frame, as in `SiteFrame`. */
  east: Vector3;
  up: Vector3;
  south: Vector3;
}

export function bodyFixedFrame(direction: Vector3): LocalFrame {
  const up = direction.clone().normalize();
  const east = new Vector3(0, 1, 0).cross(up).normalize();
  return { up, east, south: new Vector3().crossVectors(east, up) };
}

/** A point of a site, given in the site frame, as a body-fixed position. */
export function sitePoint(site: Site, body: BodyData, offset: readonly [number, number, number]): Vector3 {
  const { up, east, south } = bodyFixedFrame(directionFromLatLon(site.latitude, site.longitude, new Vector3()));
  return up.clone().multiplyScalar(body.radius).addScaledVector(east, offset[0]).addScaledVector(south, offset[2])
    .setLength(body.radius + offset[1]);
}
