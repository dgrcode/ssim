import { Quaternion, Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { perpendicular, rotated, smoothstep } from './math';
import { bodyIds, bodyPosition } from './world';

/** A transfer path starts in an orbit around a body, or at a free point that moves with a body. */
export type Departure =
  | { kind: 'orbit'; body: BodyId; u: Vector3; normal: Vector3; radius: number; rate: number }
  | { kind: 'free'; body: BodyId; position: Vector3; velocity: Vector3 };

export interface TransferPath {
  from: Departure;
  to: BodyId;
  /** The radius of the orbit at the end. */
  radius: number;
}

export interface PathProgress {
  /** Fraction of the distance, from 0 to 1. */
  s: number;
  /** Game seconds since the start, and until the end. */
  elapsed: number;
  left: number;
  /** Time constant of the change between orbit and straight flight. A small value removes the change. */
  settle: number;
  /** True for fast travel: the direction changes near the departure body, not at a fraction of the distance. */
  nearTurn: boolean;
}

export function departureOrigin(ctx: GameContext, from: Departure, p: PathProgress, time = ctx.state.time): Vector3 {
  const origin = bodyPosition(ctx, from.body, time);
  if (from.kind === 'orbit') return origin;
  const coast = Math.max(600, from.velocity.length() / 20);
  return origin.add(from.position).addScaledVector(from.velocity, coast * (1 - Math.exp(-p.elapsed / coast)));
}

/** The distance that `s` covers. */
export function pathLength(ctx: GameContext, path: TransferPath, p: PathProgress, time = ctx.state.time): number {
  const inner = path.from.kind === 'orbit' ? path.from.radius : 0;
  return Math.max(1, departureOrigin(ctx, path.from, p, time).distanceTo(bodyPosition(ctx, path.to, time)) - inner - path.radius);
}

/** The direction from the target to the ship and the orbit normal at the end of the path. */
export function arrivalFrame(ctx: GameContext, path: TransferPath, p: PathProgress, time = ctx.state.time) {
  const exit = departureOrigin(ctx, path.from, p, time).sub(bodyPosition(ctx, path.to, time)).normalize();
  const normal = perpendicular(exit, new Vector3(0, 1, 0));
  const rate = Math.sqrt(ctx.bodies[path.to].mu / path.radius ** 3);
  const angle = rate * p.settle * Math.exp(-p.left / p.settle) * smoothstep((p.s - 0.6) / 0.3);
  return { u: rotated(exit, normal, angle), normal, rate };
}

/** The world position on a transfer path. No part of the path is inside a body. */
export function pathPosition(ctx: GameContext, path: TransferPath, p: PathProgress, time = ctx.state.time): Vector3 {
  const { from } = path;
  const length = pathLength(ctx, path, p, time);
  let out: Vector3;
  if (p.s >= 0.5) {
    const { u } = arrivalFrame(ctx, path, p, time);
    out = bodyPosition(ctx, path.to, time).addScaledVector(u, path.radius + length * (1 - p.s));
  } else {
    const origin = departureOrigin(ctx, from, p, time);
    const toTarget = bodyPosition(ctx, path.to, time).sub(origin).normalize();
    if (from.kind === 'free') {
      out = origin.addScaledVector(toTarget, length * p.s);
    } else {
      const turned = from.rate * p.settle * (1 - Math.exp(-p.elapsed / p.settle));
      const exit = rotated(from.u, from.normal, from.rate * p.settle);
      const weight = p.nearTurn ? smoothstep((length * p.s) / (20 * from.radius)) : smoothstep(p.s / 0.06);
      const turn = new Quaternion().slerp(new Quaternion().setFromUnitVectors(exit, toTarget), weight);
      const u = rotated(from.u, from.normal, turned).applyQuaternion(turn);
      out = origin.addScaledVector(u, from.radius + length * p.s);
    }
  }
  return avoidBodies(ctx, out, time, from.kind === 'orbit' ? [path.to, from.body] : [path.to]);
}

/** Moves a point out of the region around each body that is not in `except`. */
function avoidBodies(ctx: GameContext, point: Vector3, time: number, except: BodyId[]): Vector3 {
  for (const id of bodyIds(ctx)) {
    if (except.includes(id)) continue;
    const center = bodyPosition(ctx, id, time);
    const keep = ctx.bodies[id].radius * (ctx.bodies[id].kind === 'star' ? 4 : 1.2);
    const away = point.clone().sub(center);
    const d = away.length();
    if (d >= 2 * keep) continue;
    if (d < 1) away.set(0, 1, 0);
    point.copy(center).add(away.setLength(keep + (d * d) / (4 * keep)));
  }
  return point;
}
