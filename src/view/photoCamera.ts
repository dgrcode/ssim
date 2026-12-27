import { Quaternion, Vector3 } from 'three';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, VEHICLE_DIAMETER } from '../core/sites';
import type { GameContext } from '../core/types';
import { keepOutsideCylinder } from './clearance';

/** The controls of one frame. */
export interface PhotoMove {
  /** The drag in rad. Positive values move the view to the right and up. */
  turnX: number;
  turnY: number;
  /** From -1 to 1. */
  right: number;
  forward: number;
  roll: number;
  /** The wheel or the pinch, in px. */
  zoom: number;
  /** True when the drag turns the camera at its place, and the forward control moves it up. */
  inPlace: boolean;
}

/** The farthest distances in m from the camera to the subject. The game draws the ground and the shadows only near the subject. */
const FARTHEST = { captain: 400, ship: 2700 };
const NEAREST = 0.7;
/** The speed of the camera is this part of the distance to the subject in 1 s. */
const SPEED = 0.6;
/** The camera does not look more straight up or down than this, as the cosine of the angle. */
const STEEPEST = 0.08;

const Y = new Vector3(0, 1, 0);

/** A camera that moves freely around the captain or the ship while the time stands still. */
export class PhotoCamera {
  private position = new Vector3();
  private quaternion = new Quaternion();
  private subject = new Vector3();
  /** The direction that the horizon keeps, or `null` in space. */
  private up: Vector3 | null = null;
  private onFoot = false;
  /** True when the camera is in the helmet or in the cabin. It then turns, but does not move. */
  private inside = false;

  /** Starts at the present picture. */
  enter(ctx: GameContext, inside: boolean): void {
    const { state, camera, cameraPosition, ephemeris } = ctx;
    const { ship, captain, booster, phase } = state;
    this.position.copy(cameraPosition);
    this.quaternion.copy(camera.quaternion);
    this.onFoot = phase === 'surface';
    this.inside = inside;
    const vertical = (this.onFoot ? captain.position : ship.position).clone().sub(ephemeris.position(ship.referenceBody, state.time, new Vector3())).normalize();
    this.up = phase === 'space' ? null : vertical;
    if (this.onFoot) this.subject.copy(captain.position).add(vertical);
    else this.subject.set(0, (SHIP_HEIGHT - (booster.attached ? BOOSTER_HEIGHT : 0)) / 2, 0).applyQuaternion(ship.orientation).add(ship.position);
  }

  /** The distance in m that the focus uses as the distance of the subject. */
  get distance(): number {
    if (this.inside) return 1;
    const offset = this.subject.clone().sub(this.position);
    const depth = offset.dot(new Vector3(0, 0, -1).applyQuaternion(this.quaternion));
    return Math.max(NEAREST, depth, offset.length() * 0.3);
  }

  private rotate(turn: Quaternion, around: Vector3 | null): void {
    this.quaternion.premultiply(turn).normalize();
    if (around) this.position.sub(around).applyQuaternion(turn).add(around);
  }

  /** `keepClear` moves `ctx.cameraPosition` out of the ground. */
  update(ctx: GameContext, move: PhotoMove, seconds: number, keepClear: (ctx: GameContext) => void): void {
    const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(this.quaternion);
    const turn = (direction: Vector3, angle: number) => new Quaternion().setFromAxisAngle(direction, angle);
    const inPlace = move.inPlace || this.inside;
    const center = inPlace ? null : this.subject;
    if (move.turnX) this.rotate(turn(this.up ?? axis(0, 1, 0), -move.turnX), center);
    if (move.turnY) {
      const pitch = turn(axis(1, 0, 0), move.turnY);
      const steep = this.up && axis(0, 1, 0).applyQuaternion(pitch).dot(this.up) < Math.min(STEEPEST, axis(0, 1, 0).dot(this.up));
      if (!steep) this.rotate(pitch, center);
    }
    if (move.roll) this.rotate(turn(axis(0, 0, -1), move.roll * seconds), null);

    if (!this.inside) {
      const offset = this.position.clone().sub(this.subject);
      offset.multiplyScalar(Math.exp(move.zoom * 0.001));
      const reach = Math.max(2, offset.length()) * SPEED * seconds;
      offset.add(axis(move.right, move.inPlace ? move.forward : 0, move.inPlace ? 0 : -move.forward).multiplyScalar(reach));
      this.position.copy(this.subject).add(offset.clampLength(NEAREST, this.onFoot ? FARTHEST.captain : FARTHEST.ship));
      this.stayOutsideHull(ctx);
    }
    ctx.cameraPosition.copy(this.position);
    if (!this.inside) keepClear(ctx);
    this.position.copy(ctx.cameraPosition);
    ctx.camera.quaternion.copy(this.quaternion);
  }

  private stayOutsideHull(ctx: GameContext): void {
    const { ship, booster } = ctx.state;
    const axis = Y.clone().applyQuaternion(ship.orientation);
    const below = booster.attached ? BOOSTER_HEIGHT : 2;
    const middle = axis.clone().multiplyScalar(SHIP_HEIGHT / 2);
    const camera = this.position.clone().sub(ship.position);
    keepOutsideCylinder(camera, middle, axis.clone().multiplyScalar(-below), axis, VEHICLE_DIAMETER / 2 + 1.5, SHIP_HEIGHT + below + 1);
    this.position.copy(ship.position).add(camera);
  }
}
