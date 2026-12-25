/** The direction of the outside camera around the ship. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { FreeView } from './freeView';
import { shipOrbit } from './orbit';

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** The camera looks a little down at the ship, and more during a landing, so that the planet is in the view. */
const PITCH = -0.18;
const LANDING_PITCH = -0.4;
/** On a trip, the target is this far above and to the side of the ship in the picture, in rad. */
const TARGET_ABOVE = 0.24;
const TARGET_ASIDE = 0.2;
/** The highest speed in rad/s and the acceleration in rad/s² at which the camera turns without the player. */
const TURN_SPEED = 0.4;
const TURN_ACCELERATION = 0.35;

/** The turn from the axes of a camera to the world axes, for a camera that looks along `forward`. */
export function lookRotation(forward: Vector3, up: Vector3, out = new Quaternion()): Quaternion {
  return out.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), forward, up));
}

/** The direction from the center of the reference body to the ship. */
function upFrom({ state, ephemeris }: GameContext): Vector3 {
  return state.ship.position.clone().sub(ephemeris.position(state.ship.referenceBody, state.time, new Vector3())).normalize();
}

/** Follows how the direction to one body turns, from frame to frame. A change to a different body gives no turn. */
class Carrier {
  private body: BodyId | null = null;
  private up = new Vector3();

  /** The turn since the last call. */
  next(ctx: GameContext): Quaternion {
    const up = upFrom(ctx);
    const turn = new Quaternion();
    if (ctx.state.ship.referenceBody === this.body) turn.setFromUnitVectors(this.up, up);
    this.body = ctx.state.ship.referenceBody;
    this.up.copy(up);
    return turn;
  }
}

/**
 * The view keeps its direction from frame to frame. It turns with the player, with the planet below the ship,
 * and gradually to its default direction. It turns to the default direction only if the player did not turn it on this trip.
 */
export class ShipView {
  /** The turn from the camera axes to the world axes. */
  readonly rotation = new Quaternion();
  readonly free = new FreeView();
  private started = false;
  private touched = false;
  private carrier = new Carrier();
  private stage = '';
  private speed = 0;

  /** Starts again from the default direction. */
  reset(): void {
    this.started = false;
  }

  /** Continues from a direction that a different camera shows. */
  continueFrom(rotation: Quaternion): void {
    this.rotation.copy(rotation);
    this.started = true;
    this.touched = false;
  }

  update(ctx: GameContext, dt: number, drag: { yaw: number; pitch: number }): void {
    const { phase, ship } = ctx.state;
    const looking = drag.yaw !== 0 || drag.pitch !== 0;
    const flying = phase === 'space' && (ship.autopilot === 'manual' || ship.autopilot === 'coast');
    this.free.update(dt, phase === 'space' ? ship.autopilot : 'hold', flying && shipOrbit(ctx)?.status === 'stable', looking);

    const travels = phase === 'space' && ship.autopilot === 'transfer';
    const stage = travels ? 'trip' : phase === 'space' || phase === 'landing' ? 'flight' : phase;
    if (stage !== this.stage && stage !== 'flight') this.touched = false;
    this.stage = stage;

    const up = upFrom(ctx);
    const turn = this.carrier.next(ctx);
    if (!this.started) this.rotation.copy(this.ahead(ctx, up));
    else if (!this.free.active) this.rotation.premultiply(turn);
    this.started = true;

    if (looking) {
      this.touched = true;
      const above = Y.clone().applyQuaternion(this.rotation);
      if (travels || this.free.active) this.rotation.multiply(new Quaternion().setFromAxisAngle(Y, drag.yaw));
      else this.rotation.premultiply(new Quaternion().setFromAxisAngle(up, drag.yaw * (above.dot(up) < 0 ? -1 : 1)));
      this.rotation.multiply(new Quaternion().setFromAxisAngle(X, drag.pitch));
    }
    this.rotation.normalize();
    if (this.touched || this.free.active) this.speed = 0;
    else this.turnTo(travels ? this.toTarget(ctx) : this.level(up, phase === 'landing' ? LANDING_PITCH : PITCH), dt);
  }

  private turnTo(goal: Quaternion, dt: number): void {
    const angle = this.rotation.angleTo(goal);
    this.speed = Math.min(TURN_SPEED, this.speed + TURN_ACCELERATION * dt, angle);
    if (angle > 1e-6) this.rotation.slerp(goal, Math.min(1, (this.speed * dt) / angle));
  }

  /** The default direction behind a ship that flies or stands. */
  private ahead(ctx: GameContext, up: Vector3): Quaternion {
    const { orientation } = ctx.state.ship;
    const flat = Z.clone().negate().applyQuaternion(orientation).projectOnPlane(up);
    if (flat.lengthSq() < 1e-3) flat.copy(X).applyQuaternion(orientation).projectOnPlane(up);
    return this.pitched(flat.normalize(), up, PITCH);
  }

  private pitched(flat: Vector3, up: Vector3, pitch: number): Quaternion {
    return lookRotation(flat.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)), up);
  }

  /** The nearest view with a horizontal horizon. */
  private level(up: Vector3, pitch: number): Quaternion {
    const forward = Z.clone().negate().applyQuaternion(this.rotation);
    const flat = forward.clone().projectOnPlane(up);
    if (flat.lengthSq() < 0.05) flat.addScaledVector(Y.clone().applyQuaternion(this.rotation).projectOnPlane(up), forward.dot(up) > 0 ? -1 : 1);
    return this.pitched(flat.normalize(), up, pitch);
  }

  /** The nearest view that shows the target of the trip next to the ship. */
  private toTarget({ state, ephemeris }: GameContext): Quaternion {
    if (!state.target) return this.rotation;
    const direction = ephemeris.position(state.target, state.time, new Vector3()).sub(state.ship.position).normalize();
    const place = new Vector3(TARGET_ASIDE, TARGET_ABOVE, -1).normalize();
    const now = place.clone().applyQuaternion(this.rotation);
    return new Quaternion().setFromUnitVectors(now, direction).multiply(this.rotation);
  }
}
