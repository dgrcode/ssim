import { Matrix4, Quaternion, Vector3 } from 'three';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, siteFrame, SITES, VEHICLE_DIAMETER } from '../core/sites';
import type { BodyId, GameContext, PersonType } from '../core/types';
import { keepOutsideCylinder } from './clearance';
import { FreeView } from './freeView';
import { shipOrbit } from './orbit';
import { cabinShake, outsideShake, shakeAngles } from './shake';
import { selectShot, type Shot } from './shots';
import { panelLayout } from './timeline';

/**
 * The pilot eye in ship local axes. It is above the nose, so that the hull and the flaps
 * do not cover the windows when the seat turns.
 */
export const COCKPIT_EYE = new Vector3(0, SHIP_HEIGHT + 4, 0);

const EYE_HEIGHT: Record<PersonType, number> = {
  'adult-male': 1.68, 'adult-female': 1.6, 'teen-male': 1.55, 'teen-female': 1.5, 'kid-male': 1.15, 'kid-female': 1.15, baby: 0.5,
};

const BASE_FOV = 55;
/** During a landing, the camera looks down more, so that the planet is in the view. */
const LANDING_PITCH = -0.22;
/** The angle of the horizon above the center of the cockpit window, in rad. */
const HORIZON_IN_WINDOW = 0.14;
/** During the launch, the timeline covers the screens, so the pilot looks more at the window. */
const LAUNCH_PITCH = 0.2;
/** The pilot looks a little down, so that the screens are above the buttons. */
const COCKPIT_PITCH = -0.07;
/** The outside camera looks a little down at the ship. */
const ORBIT_PITCH = -0.18;
const BLEND_SECONDS = 1.4;
const AROUND_SECONDS = 2.6;
/** The camera that looks back, relative to the nose of the ship in m. */
const STERN_CAMERA = { ahead: 58, side: 38, above: 24 };
/** This camera looks a little down, so that the ship is above the instruments. */
const STERN_AIM_BELOW = 0.12;
const GROUND_CLEARANCE = 2;
const CAMERA_ABOVE_TERRAIN = 0.35;
/** The launch camera in the site frame. It is south of the pad, so that the ship is in front of the tower. */
const LAUNCH_CAMERA = new Vector3(85, 4, 245);
/** The height above the site of the highest part that the launch view shows. */
const LAUNCH_TOP = 152;
/** The launch views. A change between two of them is a cut, not a blend. */
const LAUNCH_SHOTS = new Set<Shot>(['pad', 'engine', 'aerial', 'chase', 'track']);
/** The chase camera relative to the center of the rocket in the site frame: west, below, and south. */
const CHASE_CAMERA = new Vector3(-70, -45, 440);
/** The chase camera looks at a point this far below the center, so that the trail is in the view. */
const CHASE_AIM_BELOW = 55;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The look input of one frame. */
export interface LookInput {
  dragX: number;
  dragY: number;
  zoom: number;
  stickX: number;
  stickY: number;
}

interface Pose {
  /** Position relative to the anchor. */
  offset: Vector3;
  quaternion: Quaternion;
  fov: number;
  /** True when the field of view must not become wider on a tall screen. */
  fixedFov?: boolean;
}

type AnchorKind = 'ship' | 'captain';

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function lookRotation(forward: Vector3, up: Vector3, out: Quaternion): Quaternion {
  const matrix = new Matrix4().lookAt(new Vector3(), forward, up);
  return out.setFromRotationMatrix(matrix);
}

function basis(right: Vector3, up: Vector3, back: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, back));
}

/** The pilot looks to the nose. */
const COCKPIT_FLIGHT = basis(new Vector3(-1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, -1, 0));
/** The pilot looks to the horizon while the ship stands on its tail. */
const COCKPIT_UPRIGHT = basis(new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1));

export class CameraRig {
  userView: 'third-person' | 'first-person' = 'third-person';
  /** True in the frames where the camera is at the pilot eye or the captain eyes. */
  inside = false;
  /** Rotation from the cockpit axes to the world axes. */
  readonly cockpitOrientation = new Quaternion();
  private orbit = { yaw: 0, pitch: ORBIT_PITCH, zoom: 1 };
  /** True while the outside camera has no limit in its pitch. */
  private turnsFreely = false;
  /** The distance in m from the camera to the captain on a surface. */
  private walkDistance = 5.5;
  private look = { yaw: 0, pitch: COCKPIT_PITCH };
  /** True while the pilot turns the head back to the front. */
  private lookReturns = false;
  private free = new FreeView();
  /** The rotation of the outside camera in manual flight. It does not turn with the ship or with the horizon. */
  private freeRotation: Quaternion | null = null;
  private chaseYaw = 0;
  private heading = new Vector3();
  private shotKey = '';
  private shot: Shot = null;
  private elapsed = 0;
  private anchorKind: AnchorKind = 'ship';
  private last: Pose | null = null;
  private from: Pose | null = null;
  private blend = 1;
  /** True when the blend goes around the ship, and not in a straight line. */
  private around = false;
  private seatMode = '';
  private seatTurn = new Quaternion();
  private seatBlend = 1;
  /** The ground camera of a shot, in the body-fixed frame. */
  private ground: Vector3 | null = null;

  /** Changes between the outside view and the inside view. The outside view includes the special views. */
  toggle(): void {
    this.userView = this.userView === 'third-person' ? 'first-person' : 'third-person';
    this.look = { yaw: 0, pitch: COCKPIT_PITCH };
  }

  /** Forgets the previous pose, so that the next frame does not blend. */
  reset(): void {
    this.last = null;
    this.from = null;
    this.blend = 1;
    this.shotKey = '';
    this.seatMode = '';
  }

  private anchor(ctx: GameContext, kind: AnchorKind): Vector3 {
    return kind === 'captain' ? ctx.state.captain.position : ctx.state.ship.position;
  }

  private radialUp(ctx: GameContext, position: Vector3, body: BodyId): Vector3 {
    return position.clone().sub(ctx.ephemeris.position(body, ctx.state.time, new Vector3())).normalize();
  }

  update(ctx: GameContext, dt: number, input: LookInput): void {
    const { state, camera } = ctx;
    const onFoot = state.phase === 'surface';
    const kind: AnchorKind = onFoot ? 'captain' : 'ship';
    const shot = this.userView === 'third-person' ? selectShot(state, this.rise(ctx)) : null;
    state.view = this.userView === 'first-person' ? 'first-person' : shot && shot !== 'stern' ? 'cinematic' : 'third-person';

    const key = `${state.view}:${shot ?? ''}:${kind}`;
    if (key !== this.shotKey) {
      const cut = shot !== this.shot && LAUNCH_SHOTS.has(shot) && LAUNCH_SHOTS.has(this.shot);
      this.around = kind === 'ship' && state.view !== 'first-person' && (shot === 'stern' || this.shot === 'stern');
      if (this.last && !cut) {
        const offset = this.last.offset.clone().add(this.anchor(ctx, this.anchorKind)).sub(this.anchor(ctx, kind));
        this.from = { offset, quaternion: this.last.quaternion.clone(), fov: this.last.fov };
        this.blend = 0;
      }
      if (cut) this.from = null;
      this.chaseYaw = 0;
      this.ground = null;
      this.shotKey = key;
      this.shot = shot;
    }
    this.anchorKind = kind;

    const drag = { yaw: -input.dragX * 0.005 - input.stickX * dt * 2, pitch: -input.dragY * 0.005 + input.stickY * dt * 1.5 };
    this.updateFreeView(ctx, dt, drag.yaw !== 0 || drag.pitch !== 0);
    this.orbit.zoom = clamp(this.orbit.zoom * Math.exp(input.zoom * 0.001), 0.6, 8);

    this.walkDistance += ((state.captain.quad === 'driving' ? 6.8 : 5.5) - this.walkDistance) * Math.min(1, dt * 2);

    const pose: Pose = { offset: new Vector3(), quaternion: new Quaternion(), fov: BASE_FOV };
    this.updateCockpitBasis(ctx, dt);
    if (state.view === 'first-person') {
      if (onFoot) this.helmet(ctx, pose);
      else this.cockpit(ctx, pose, drag, dt);
    } else if (shot === 'pad' || shot === 'engine') this.launchShot(ctx, pose, shot);
    else if (shot === 'aerial') this.aerialShot(ctx, pose);
    else if (shot === 'chase') this.chaseShot(ctx, pose, drag);
    else if (shot === 'track') this.trackShot(ctx, pose);
    else if (shot === 'separation') this.separationShot(ctx, pose);
    else if (shot === 'stern') this.sternShot(ctx, pose);
    else if (shot === 'landing') this.landingShot(ctx, pose);
    else if (onFoot) this.captainOrbit(ctx, pose);
    else this.shipOrbit(ctx, pose, drag);

    if (this.from && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / (this.around ? AROUND_SECONDS : BLEND_SECONDS));
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      if (this.around) this.goAround(ctx, pose.offset, t);
      else pose.offset.lerpVectors(this.from.offset, pose.offset, t);
      pose.quaternion.slerpQuaternions(this.from.quaternion, pose.quaternion.clone(), t);
      pose.fov = this.from.fov + (pose.fov - this.from.fov) * t;
    }
    this.inside = state.view === 'first-person' && this.blend > 0.85;
    this.last = pose;

    ctx.cameraPosition.copy(this.anchor(ctx, kind)).add(pose.offset);
    if (state.view !== 'first-person') {
      if (onFoot) this.stayOutsideShip(ctx);
      this.stayAboveGround(ctx);
    }
    camera.quaternion.copy(pose.quaternion);
    this.elapsed += dt;
    this.shake(ctx, pose.fov);
    const fov = camera.aspect < 1 && !pose.fixedFov
      ? (2 * Math.atan(Math.tan((pose.fov * Math.PI) / 360) / Math.sqrt(camera.aspect)) * 180) / Math.PI
      : pose.fov;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  /** Starts and ends the free camera of manual flight. At the end, the camera turns gradually to its default direction. */
  private updateFreeView(ctx: GameContext, dt: number, looking: boolean): void {
    const { state } = ctx;
    const before = this.free.active;
    const { autopilot } = state.ship;
    const flying = state.phase === 'space' && (autopilot === 'manual' || autopilot === 'coast');
    this.free.update(dt, state.phase === 'space' ? autopilot : 'hold', flying && shipOrbit(ctx)?.status === 'stable', looking);
    if (!before || this.free.active) return;
    this.lookReturns = true;
    this.look.yaw = Math.atan2(Math.sin(this.look.yaw), Math.cos(this.look.yaw));
    if (!this.freeRotation) return;
    this.freeRotation = null;
    const { ship, time } = state;
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    this.heading.crossVectors(up, ship.velocity.clone().sub(ctx.ephemeris.velocity(ship.referenceBody, time, new Vector3())));
    this.orbit.yaw = 0;
    this.orbit.pitch = ORBIT_PITCH;
    if (this.last && this.userView === 'third-person' && state.phase === 'space') {
      this.from = this.last;
      this.blend = 0;
      this.around = true;
    }
  }

  /** Moves the camera on an arc around the ship, from the start of the blend to `offset`. */
  private goAround(ctx: GameContext, offset: Vector3, t: number): void {
    const middle = Y.clone().applyQuaternion(ctx.state.ship.orientation).multiplyScalar(SHIP_HEIGHT / 2);
    const start = this.from!.offset.clone().sub(middle);
    const end = offset.clone().sub(middle);
    const turn = new Quaternion().slerp(new Quaternion().setFromUnitVectors(start.clone().normalize(), end.clone().normalize()), t);
    const distance = start.length() + (end.length() - start.length()) * t;
    offset.copy(start).normalize().applyQuaternion(turn).multiplyScalar(distance).add(middle);
  }

  private stayOutsideShip(ctx: GameContext): void {
    const { ship, captain, crew } = ctx.state;
    const axis = Y.clone().applyQuaternion(ship.orientation);
    const up = this.radialUp(ctx, captain.position, ship.referenceBody);
    const head = captain.position.clone().addScaledVector(up, EYE_HEIGHT[crew[0]?.type ?? 'adult-female']).sub(ship.position);
    const camera = ctx.cameraPosition.clone().sub(ship.position);
    keepOutsideCylinder(camera, head, axis.clone().multiplyScalar(-2), axis, VEHICLE_DIAMETER / 2 + 2.5, SHIP_HEIGHT + 4);
    ctx.cameraPosition.copy(ship.position).add(camera);
  }

  private stayAboveGround(ctx: GameContext): void {
    const clearance = ctx.groundClearance?.(ctx.cameraPosition);
    if (clearance !== undefined && clearance < CAMERA_ABOVE_TERRAIN) {
      ctx.cameraPosition.addScaledVector(this.radialUp(ctx, ctx.cameraPosition, ctx.state.ship.referenceBody), CAMERA_ABOVE_TERRAIN - clearance);
    }
    for (const body of Object.values(ctx.bodies)) {
      if (!body.hasSolidSurface) continue;
      const center = ctx.ephemeris.position(body.id, ctx.state.time, new Vector3());
      const relative = ctx.cameraPosition.clone().sub(center);
      const min = body.radius + (ctx.state.phase === 'surface' ? 0.3 : GROUND_CLEARANCE);
      if (relative.length() < min) ctx.cameraPosition.copy(center).add(relative.setLength(min));
    }
  }

  /**
   * The direction of the pilot seat. The seat turns in the ship, so that the window shows the important object:
   * the horizon on a surface and in an orbit, and the target in a transfer. In manual flight, it shows the nose direction.
   */
  private seatOrientation(ctx: GameContext): { mode: string; orientation: Quaternion } {
    const { ship, phase, target, time } = ctx.state;
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    const nose = Y.clone().applyQuaternion(ship.orientation);
    if (phase !== 'space') {
      const weight = clamp((nose.dot(up) - 0.5) / 0.45, 0, 1);
      return { mode: 'surface', orientation: ship.orientation.clone().multiply(COCKPIT_FLIGHT.clone().slerp(COCKPIT_UPRIGHT, weight)) };
    }
    if (ship.autopilot === 'transfer' && target) {
      const forward = ctx.ephemeris.position(target, time, new Vector3()).sub(ship.position).normalize();
      return { mode: 'target', orientation: lookRotation(forward, up, new Quaternion()) };
    }
    const body = ctx.bodies[ship.referenceBody];
    const altitude = ship.position.distanceTo(ctx.ephemeris.position(body.id, time, new Vector3())) - body.radius;
    if (!this.free.active && altitude < body.radius) {
      const heading = ship.velocity.clone().sub(ctx.ephemeris.velocity(body.id, time, new Vector3())).projectOnPlane(up);
      if (heading.lengthSq() < 1) heading.copy(nose).projectOnPlane(up);
      const elevation = -Math.acos(body.radius / (body.radius + Math.max(0, altitude))) - HORIZON_IN_WINDOW;
      const forward = heading.normalize().multiplyScalar(Math.cos(elevation)).addScaledVector(up, Math.sin(elevation));
      return { mode: 'horizon', orientation: lookRotation(forward, up, new Quaternion()) };
    }
    return { mode: 'nose', orientation: ship.orientation.clone().multiply(COCKPIT_FLIGHT) };
  }

  /** A change of the seat mode turns the seat gradually. */
  private updateCockpitBasis(ctx: GameContext, dt: number): void {
    const { mode, orientation } = this.seatOrientation(ctx);
    if (mode !== this.seatMode) {
      this.seatTurn.copy(this.cockpitOrientation).multiply(orientation.clone().invert());
      this.seatBlend = this.last && this.seatMode ? 0 : 1;
      this.seatMode = mode;
    }
    this.seatBlend = Math.min(1, this.seatBlend + dt / 2);
    const t = this.seatBlend * this.seatBlend * (3 - 2 * this.seatBlend);
    this.cockpitOrientation.copy(this.seatTurn).slerp(new Quaternion(), t).multiply(orientation);
  }

  private cockpit(ctx: GameContext, pose: Pose, drag: { yaw: number; pitch: number }, dt: number): void {
    if (drag.yaw !== 0 || drag.pitch !== 0) this.lookReturns = false;
    if (this.lookReturns) {
      const rest = Math.exp(-2 * dt);
      this.look.yaw *= rest;
      this.look.pitch = COCKPIT_PITCH + (this.look.pitch - COCKPIT_PITCH) * rest;
    }
    this.look.yaw += drag.yaw;
    this.look.pitch = clamp(this.look.pitch + drag.pitch, -Math.PI / 2, Math.PI / 2);
    const launching = ctx.state.launch.events.length > 0 && (ctx.state.phase === 'launchpad' || ctx.state.phase === 'ascent');
    pose.offset.copy(COCKPIT_EYE).applyQuaternion(ctx.state.ship.orientation);
    pose.quaternion
      .copy(this.cockpitOrientation)
      .multiply(new Quaternion().setFromAxisAngle(Y, this.look.yaw))
      .multiply(new Quaternion().setFromAxisAngle(X, this.look.pitch + (launching ? LAUNCH_PITCH : 0)));
    pose.fov = 62;
  }

  private helmet(ctx: GameContext, pose: Pose): void {
    const { captain, crew } = ctx.state;
    const height = EYE_HEIGHT[crew[0]?.type ?? 'adult-female'];
    const forward = new Vector3(0, 0, -1).applyQuaternion(captain.orientation);
    pose.offset.copy(Y).applyQuaternion(captain.orientation).multiplyScalar(height).addScaledVector(forward, 0.12);
    pose.quaternion.copy(captain.orientation).multiply(new Quaternion().setFromAxisAngle(X, captain.lookPitch));
    pose.fov = 70;
  }

  private captainOrbit(ctx: GameContext, pose: Pose): void {
    const { captain, crew, ship } = ctx.state;
    const height = EYE_HEIGHT[crew[0]?.type ?? 'adult-female'];
    const up = this.radialUp(ctx, captain.position, ship.referenceBody);
    const forward = new Vector3(0, 0, -1).applyQuaternion(captain.orientation).projectOnPlane(up).normalize();
    const pitch = clamp(captain.lookPitch - 0.18, -1.3, 0.9);
    const direction = forward.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    pose.offset.copy(up).multiplyScalar(height).addScaledVector(direction, -this.walkDistance * this.orbit.zoom);
    lookRotation(direction, up, pose.quaternion);
  }

  /** The center and the height of the ship, with the booster when it is attached. */
  private stack(ctx: GameContext): { center: Vector3; height: number } {
    const { ship, booster } = ctx.state;
    const bottom = booster.attached ? -BOOSTER_HEIGHT : 0;
    const center = Y.clone().applyQuaternion(ship.orientation).multiplyScalar((SHIP_HEIGHT + bottom) / 2);
    return { center, height: SHIP_HEIGHT - bottom };
  }

  private shipOrbit(ctx: GameContext, pose: Pose, drag: { yaw: number; pitch: number }): void {
    const { ship } = ctx.state;
    if (this.free.active) {
      this.freeRotation ??= (this.last?.quaternion ?? ctx.camera.quaternion).clone();
      this.freeRotation
        .multiply(new Quaternion().setFromAxisAngle(Y, drag.yaw))
        .multiply(new Quaternion().setFromAxisAngle(X, drag.pitch))
        .normalize();
      const { center, height } = this.stack(ctx);
      pose.quaternion.copy(this.freeRotation);
      pose.offset.set(0, 0, height * 1.6 * this.orbit.zoom).applyQuaternion(this.freeRotation).add(center);
      return;
    }
    const landing = ctx.state.phase === 'landing';
    this.orbit.pitch += drag.pitch;
    if (ctx.state.phase === 'space') this.turnsFreely = true;
    else this.limitPitch();
    this.orbit.yaw += drag.yaw * Math.sign(Math.cos(this.orbit.pitch));
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    if (this.heading.lengthSq() === 0) this.heading.set(0, 0, -1).applyQuaternion(ship.orientation);
    this.heading.projectOnPlane(up);
    if (this.heading.lengthSq() < 1e-6) this.heading.set(1, 0, 0).applyQuaternion(ship.orientation).projectOnPlane(up);
    this.heading.normalize();
    const flat = this.heading.clone().applyAxisAngle(up, this.orbit.yaw);
    const pitch = landing ? clamp(this.orbit.pitch + LANDING_PITCH, -1.4, 1.2) : this.orbit.pitch;
    const above = up.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(flat, -Math.sin(pitch));
    const direction = flat.multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    const { center, height } = this.stack(ctx);
    pose.offset.copy(center).addScaledVector(direction, -height * (landing ? 2.6 : 1.6) * this.orbit.zoom);
    if (ctx.state.phase === 'ascent') pose.offset.addScaledVector(up, -height * 0.3);
    lookRotation(direction, above, pose.quaternion);
  }

  /** Keeps the outside camera away from the vertical direction. A camera that is upside down turns gradually to the limit. */
  private limitPitch(): void {
    const pitch = Math.atan2(Math.sin(this.orbit.pitch), Math.cos(this.orbit.pitch));
    this.orbit.pitch = clamp(pitch, -1.4, 1.2);
    const fromSpace = this.turnsFreely;
    this.turnsFreely = false;
    if (!fromSpace || pitch === this.orbit.pitch || !this.last) return;
    this.from = this.last;
    this.blend = 0;
    this.around = true;
  }

  /** The position of a camera that stays on the ground. `start` gives its first position. */
  private groundPosition(ctx: GameContext, start: () => Vector3): Vector3 {
    const { ship, time } = ctx.state;
    const body = ship.referenceBody;
    const center = ctx.ephemeris.position(body, time, new Vector3());
    const spin = ctx.ephemeris.orientation(body, time, new Quaternion());
    this.ground ??= start().sub(center).applyQuaternion(spin.clone().invert());
    return this.ground.clone().applyQuaternion(spin).add(center);
  }

  /** `lower` moves the aim point down, so that the ship is above the controls at the bottom of the screen. */
  private aimFrom(ctx: GameContext, pose: Pose, position: Vector3, fit: number, maxFov: number, lower: number): void {
    const { ship } = ctx.state;
    const center = this.stack(ctx).center.addScaledVector(this.radialUp(ctx, ship.position, ship.referenceBody), -fit * lower);
    pose.offset.copy(position).sub(ship.position);
    const forward = center.clone().sub(pose.offset);
    const distance = forward.length();
    lookRotation(forward.normalize(), this.radialUp(ctx, position, ship.referenceBody), pose.quaternion);
    pose.fov = clamp((2 * Math.atan(fit / 2 / distance) * 180) / Math.PI, 9, maxFov);
  }

  /** The climb of the engine end above the launch mount, in m. Zero away from a launch site. */
  private rise(ctx: GameContext): number {
    const { ship, booster, time } = ctx.state;
    const site = SITES[ship.referenceBody];
    if (!site || !booster.attached) return 0;
    const frame = siteFrame(site, ctx.bodies[site.body], ctx.ephemeris, time);
    const up = Y.clone().applyQuaternion(frame.orientation);
    return booster.position.clone().sub(frame.origin).dot(up) - site.mountHeight;
  }

  /** Converts a point of the launch site frame to the world frame. */
  private sitePoint(ctx: GameContext, x: number, y: number, z: number): Vector3 {
    const { ship, time } = ctx.state;
    const site = SITES[ship.referenceBody]!;
    const frame = siteFrame(site, ctx.bodies[site.body], ctx.ephemeris, time);
    return new Vector3(x, y, z).applyQuaternion(frame.orientation).add(frame.origin);
  }

  /**
   * The long lens on the ground. `pad` shows the full stack and tower above the launch interface.
   * `engine` shows the engine section and follows it when it climbs.
   */
  private launchShot(ctx: GameContext, pose: Pose, shot: 'pad' | 'engine'): void {
    const { ship } = ctx.state;
    const mount = SITES[ship.referenceBody]!.mountHeight;
    const position = this.groundPosition(ctx, () => this.sitePoint(ctx, LAUNCH_CAMERA.x, LAUNCH_CAMERA.y, LAUNCH_CAMERA.z));
    const distance = Math.hypot(LAUNCH_CAMERA.x, LAUNCH_CAMERA.z);
    const angle = (height: number) => Math.atan((height - LAUNCH_CAMERA.y) / distance);

    let fov: number;
    let elevation: number;
    if (shot === 'pad') {
      // Screen positions from the top of the screen, from 0 to 1.
      const top = 0.06;
      const base = clamp(1 - (panelLayout(innerWidth, innerHeight, true).height + 70) / innerHeight, 0.45, 0.72);
      fov = (angle(LAUNCH_TOP) - angle(mount)) / (base - top);
      elevation = angle(LAUNCH_TOP) - (0.5 - top) * fov;
    } else {
      fov = (30 * Math.PI) / 180;
      elevation = angle(mount + Math.max(45, this.rise(ctx)));
    }

    const up = this.radialUp(ctx, position, ship.referenceBody);
    const toPad = this.sitePoint(ctx, 0, 0, 0).sub(position).projectOnPlane(up).normalize();
    pose.offset.copy(position).sub(ship.position);
    lookRotation(toPad.multiplyScalar(Math.cos(elevation)).addScaledVector(up, Math.sin(elevation)), up, pose.quaternion);
    pose.fov = (fov * 180) / Math.PI;
    pose.fixedFov = true;
  }

  /** A high view that looks down at the pad and the rocket. It climbs with the rocket. */
  private aerialShot(ctx: GameContext, pose: Pose): void {
    const { ship } = ctx.state;
    const rise = this.rise(ctx);
    const position = this.sitePoint(ctx, 150, rise + 420, 230);
    const target = this.sitePoint(ctx, 0, rise * 0.6 + 45, 0);
    pose.offset.copy(position).sub(ship.position);
    lookRotation(target.sub(position).normalize(), this.radialUp(ctx, position, ship.referenceBody), pose.quaternion);
    pose.fov = 36;
  }

  /** A camera that flies beside the rocket. It shows the rocket, its trail, and the horizon. The player can turn it around the rocket. */
  private chaseShot(ctx: GameContext, pose: Pose, drag: { yaw: number }): void {
    const { ship } = ctx.state;
    this.chaseYaw += drag.yaw;
    const site = SITES[ship.referenceBody]!;
    const { orientation } = siteFrame(site, ctx.bodies[site.body], ctx.ephemeris, ctx.state.time);
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    const { center } = this.stack(ctx);
    const arm = CHASE_CAMERA.clone().applyAxisAngle(Y, this.chaseYaw).applyQuaternion(orientation);
    pose.offset.copy(center).add(arm);
    const aim = center.clone().addScaledVector(up, -CHASE_AIM_BELOW);
    lookRotation(aim.sub(pose.offset).normalize(), up, pose.quaternion);
    pose.fov = 36;
  }

  /** The ground camera that follows the rocket. */
  private trackShot(ctx: GameContext, pose: Pose): void {
    const { ship } = ctx.state;
    const position = this.groundPosition(ctx, () => {
      const onSite = SITES[ship.referenceBody] && this.sitePoint(ctx, 0, 0, 0).distanceTo(ship.position) < 2000;
      return onSite ? this.sitePoint(ctx, 135, 7, 175) : this.besideShip(ctx, 220);
    });
    this.aimFrom(ctx, pose, position, 225, 58, 0.12);
  }

  /** Turns the camera a little when the engines or the wind shake it. */
  private shake(ctx: GameContext, fov: number): void {
    const { ship, booster, environment } = ctx.state;
    const throttle = booster.attached ? Math.max(booster.throttle, ship.throttle) : ship.throttle;
    if (reducedMotion()) return;
    const engines = booster.attached ? booster.position : ship.position;
    const strength = this.userView === 'first-person' ? cabinShake(throttle, environment.density, environment.speed) : outsideShake(throttle, ctx.cameraPosition.distanceTo(engines), environment.density);
    if (strength <= 0) return;
    const { pitch, yaw } = shakeAngles(this.elapsed, strength, fov);
    ctx.camera.quaternion.multiply(new Quaternion().setFromAxisAngle(X, pitch)).multiply(new Quaternion().setFromAxisAngle(Y, yaw));
  }

  /** A point on the ground to the side of the point below the ship. */
  private besideShip(ctx: GameContext, distance: number): Vector3 {
    const { ship, time } = ctx.state;
    const body = ctx.bodies[ship.referenceBody];
    const center = ctx.ephemeris.position(body.id, time, new Vector3());
    const up = this.radialUp(ctx, ship.position, body.id);
    const side = new Vector3(0, 1, 0).cross(up).normalize();
    return side.multiplyScalar(distance).addScaledVector(up, body.radius).setLength(body.radius + 14).add(center);
  }

  /** A ground camera that has the ship and the ground below it in the view. */
  private landingShot(ctx: GameContext, pose: Pose): void {
    const { ship, environment } = ctx.state;
    let position = this.groundPosition(ctx, () => this.besideShip(ctx, 330));
    if (position.distanceTo(ship.position) > 2000) {
      this.ground = null;
      position = this.groundPosition(ctx, () => this.besideShip(ctx, 330));
    }
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    const height = Math.max(0, environment.altitude);
    pose.offset.copy(position).sub(ship.position);
    const fit = height + SHIP_HEIGHT + 70;
    const aim = up.clone().multiplyScalar((SHIP_HEIGHT - height) / 2 - fit * 0.1);
    const forward = aim.sub(pose.offset);
    pose.fov = clamp((2 * Math.atan(fit / 2 / forward.length()) * 180) / Math.PI, 22, 62);
    lookRotation(forward.normalize(), this.radialUp(ctx, position, ship.referenceBody), pose.quaternion);
  }

  /** The horizontal direction to the right side of the flight path of the ship. */
  private abeam(ctx: GameContext, up: Vector3): Vector3 {
    const { ship } = ctx.state;
    const side = Y.clone().applyQuaternion(ship.orientation).cross(up);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).applyQuaternion(ship.orientation);
    return side.normalize();
  }

  /** Shows the two stages from the side. */
  private separationShot(ctx: GameContext, pose: Pose): void {
    const up = this.radialUp(ctx, ctx.state.ship.position, ctx.state.ship.referenceBody);
    const { center } = this.stack(ctx);
    pose.offset.copy(center).addScaledVector(this.abeam(ctx, up), 250).addScaledVector(up, 62);
    lookRotation(center.clone().sub(pose.offset).normalize(), up, pose.quaternion);
    pose.fov = 50;
  }

  /** Flies in front of the ship and looks back. The ship and the booster are in the view. */
  private sternShot(ctx: GameContext, pose: Pose): void {
    const { ship, booster } = ctx.state;
    const up = this.radialUp(ctx, ship.position, ship.referenceBody);
    const nose = Y.clone().applyQuaternion(ship.orientation);
    const side = this.abeam(ctx, up);
    const above = side.clone().cross(nose).normalize();
    pose.offset.copy(nose).multiplyScalar(SHIP_HEIGHT + STERN_CAMERA.ahead).addScaledVector(side, STERN_CAMERA.side).addScaledVector(above, STERN_CAMERA.above);
    const toShip = nose.clone().multiplyScalar(SHIP_HEIGHT / 2).sub(pose.offset).normalize();
    const toBooster = Y.clone().applyQuaternion(booster.orientation).multiplyScalar(BOOSTER_HEIGHT / 2).add(booster.position).sub(ship.position).sub(pose.offset).normalize();
    lookRotation(toShip.add(toBooster).normalize().addScaledVector(up, -STERN_AIM_BELOW).normalize(), up, pose.quaternion);
    pose.fov = 50;
  }
}
