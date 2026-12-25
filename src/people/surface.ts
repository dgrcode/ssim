import { BoxGeometry, CylinderGeometry, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { stepSurface } from '../core/ground';
import type { Site, SiteFrame } from '../core/sites';
import { EARTH_LANDING_SPOT, SHIP_DOOR_LOCAL, TOWER_POSITION } from '../vehicle/layout';
import { Anchored } from './anchored';
import { assignCarriers, holdBaby, type Actor } from './cast';
import { lighting, shellMaterial } from './materials';
import { avoidCircle, createWalker, JUMP_SPEED, quadGravity, stepWalker, topSpeed, walkGravity, type Walker, type WalkCommand, type WalkWorld } from './physics';
import { contactForward, cycleLength, footContact, gaitOf, type Motion } from './pose';
import { DISMOUNT_SECONDS, MOUNT_SECONDS, mountFrame, PLANTS, STAND_X, STEP, type Stand } from './mount';
import { setLamps, type Lamp } from '../core/lamps';
import { headlightShadow } from '../core/lampShadow';
import { hasHillShade } from './hill-shade';
import { JetFlight, type Circle } from './jet-flight';
import { MOON_IDS } from '../core/moons';
import { Quad, QUAD_CLEARANCE, WHEEL_PLACES, HALF_BASE, HALF_TRACK, type QuadWorld } from './quad';
import { barTurn, fitRider, LAMP, QuadModel, type Fit } from './quad-model';
import type { Rock, RockField } from './rock-field';
import { SOILS } from './soils';
import { TRACK_LENGTH, type GroundMove, type Regolith } from './terrain';
import { coastline, type Place } from './terrain-height';

const UP = new Vector3(0, 1, 0);
const LIFT_SECONDS = 4;
const BEND_SECONDS = 1.1;
const SHIP_CLEARANCE = 7;
/** The largest distance in m from the captain to the quad, to get on it. */
const QUAD_REACH = 2.7;
/** The time in s after which the captain gets on from the place that they reached. */
const APPROACH_SECONDS = 4;
/** The distance in m from the door to the lift. It keeps the walk camera out of the hull. */
const BOOM = 6.2;
/** The habitats and tanks of the base from `moonSite.ts`. */
const BASE: Circle[] = [
  { x: 62, z: -18, r: 9 }, { x: 64, z: 8, r: 8 }, { x: 78, z: -4, r: 10 }, { x: 58, z: 34, r: 9 }, { x: 80, z: 24, r: 7 },
  { x: -55, z: -20, r: 4 }, { x: -58, z: -8, r: 4 }, { x: -55, z: 4, r: 4 },
];
/** The row of solar panels and the radio mast of the base from `moonSite.ts`. */
const FIELD: Circle[] = [...Array.from({ length: 6 }, (_, i) => ({ x: -38 + i * 13, z: -68, r: 0.5, h: 6 })), { x: -48, z: 42, r: 3 }];
/** The structures of the launch sites that block the way. See the site files of the vehicle module. */
export const STRUCTURES: Partial<Record<BodyId, Circle[]>> = {
  earth: [
    { x: TOWER_POSITION.x, z: TOWER_POSITION.z, r: 8, h: 150 }, { x: 0, z: 0, r: 9, h: 100 }, { x: EARTH_LANDING_SPOT.x, z: EARTH_LANDING_SPOT.z, r: 6, h: 80 },
    { x: 120, z: -55, r: 6, h: 25 }, { x: 124, z: -40, r: 6, h: 25 }, { x: 120, z: -25, r: 6, h: 25 }, { x: -68, z: 22, r: 8 },
  ],
  moon: [...BASE, ...FIELD],
  mars: [...BASE, ...FIELD],
  mercury: [...BASE, ...FIELD],
  ...Object.fromEntries(MOON_IDS.map((id) => [id, [...BASE, ...FIELD]])),
  venus: [
    ...BASE, ...FIELD, { x: 0, z: 0, r: 9, h: 100 }, { x: -45, z: -60, r: 7, h: 100 }, { x: EARTH_LANDING_SPOT.x, z: EARTH_LANDING_SPOT.z, r: 6, h: 80 },
    { x: 40, z: -105, r: 6, h: 80 }, { x: 62, z: -105, r: 6, h: 80 },
  ],
};

interface Member {
  actor: Actor;
  walker: Walker;
  yaw: number;
  /** Real seconds after the exit command at which the member leaves the lift. */
  release: number;
  target: [number, number];
  pause: number;
  speed: number;
  held: { baby: Actor; at: number }[];
  /** The remaining part from 1 to 0 of the knee bend after a jump, and its depth. */
  landing: number;
  impact: number;
  /** The height in m that the body still has from the ground before a bump. It keeps the body and the camera steady on rough ground. */
  float: number;
  /** The forward lean of the upper body in rad. It follows the acceleration. */
  lean: number;
  /** Remaining seconds of the bend that puts a baby down. */
  bend: number;
  parent: Member | null;
}

function buildLift() {
  const group = new Group();
  const platform = new Group();
  const deck = new Mesh(new BoxGeometry(2.4, 0.08, 2.2), shellMaterial);
  deck.position.y = -0.045;
  platform.add(deck);
  for (const x of [-1.15, 1.15]) {
    const rail = new Mesh(new BoxGeometry(0.05, 0.05, 2.2), shellMaterial);
    rail.position.set(x, 1.05, 0);
    platform.add(rail);
    for (const z of [-1.05, 1.05]) {
      const post = new Mesh(new CylinderGeometry(0.025, 0.025, 1.05), shellMaterial);
      post.position.set(x, 0.52, z);
      platform.add(post);
    }
  }
  const cables = [-1.15, 1.15].map((x) => {
    const cable = new Mesh(new CylinderGeometry(0.012, 0.012, 1, 6), shellMaterial);
    cable.position.x = x;
    group.add(cable);
    return cable;
  });
  const boom = new Mesh(new BoxGeometry(2.45, 0.14, BOOM), shellMaterial);
  group.add(platform, boom);
  group.traverse((part) => {
    part.castShadow = part.receiveShadow = true;
  });
  return { group, platform, cables, boom };
}

/** The headlights look a little down, so that they show the ground in front of the wheels. */
const QUAD_LAMP = { direction: new Vector3(0, -0.13, -1).normalize(), power: 3, reach: 16 };
/** The headlights have no shadows below the first power, and full shadows from the second. */
const SHADOW_POWER = [0.2, 1.2] as const;
/** The distance in m from the captain to the quad, above which the headlights have no shadows. */
const SHADOW_RANGE = 120;
/** `pitch` applies when the camera is not in the helmet. */
const HELMET_LAMP = { pitch: -0.35, power: 1.3, reach: 7 };

/** The power of the headlights. `parked` means that the captain got off, after they drove the quad. */
export function headlightPower(dark: boolean, driving: boolean, parked: boolean): number {
  if (dark && (driving || parked)) return QUAD_LAMP.power;
  return driving ? 0.12 : 0;
}

/** The strength of the shadows of the headlights, from 0 to 1, for their power and the distance to the captain. */
export function headlightShadows(power: number, distance: number): number {
  const [from, to] = SHADOW_POWER;
  return distance > SHADOW_RANGE ? 0 : Math.min(1, Math.max(0, (power - from) / (to - from)));
}

/** Turns a walker back to land before the water becomes deeper than the boots. */
function guideFromSea(walker: Walker, flatRadius: number, dt: number) {
  const limit = coastline(walker.z, flatRadius) + 8;
  if (walker.x > limit) walker.vx = Math.min(walker.vx, walker.vx - (walker.x - limit) * 6 * dt);
}

/** No hill is higher than this in m above the ground near it. */
const HIGHEST_HILL = 3500;

/** The walk outside the landed ship. All positions are on the map of the site. Heights are in the frame of `groundFrame`. */
export class Surface {
  readonly group = new Anchored();
  private lift = buildLift();
  private members: Member[] = [];
  private captain: Member | null = null;
  private time = 0;
  private yaw = 0;
  private pitch = 0;
  private obstacles: Circle[] = [];
  private door = new Vector3();
  private foot = new Vector3();
  private outward = new Vector3();
  private site: Site | null = null;
  private jumpHeld = false;
  private center: Place = { x: 0, z: 0 };
  private quad: { body: Quad; model: QuadModel } | null = null;
  private driving = false;
  /** True while the quad brakes before the captain gets off. */
  private leaving = false;
  private fit: Fit | null = null;
  /** The time in s of the walk to the side of the quad, or `null`. */
  private approach: number | null = null;
  private stand: Stand = { side: -1, x: -STAND_X, z: 0, yaw: 0 };
  /** From 0 (on foot) to 1 (on the seat). */
  private seated = 0;
  /** The angle in rad between the view and the front of the quad. */
  private glance = 0;
  private glanceHold = 0;
  private tilt = new Quaternion();
  private rolled = [0, 0, 0, 0];
  /** The large rocks that the quad is above. */
  private below = new Set<Rock>();
  private dustDue = 0;
  private shadeCheck = 0;
  private dark = false;
  private quadPower = 0;
  /** True after the captain drove the quad. Its headlights then stay on in the dark. */
  private parked = false;
  private flight = new JetFlight();
  /** From 0 (off) to 1 (on). */
  private helmetPower = 0;

  constructor() {
    this.group.add(this.lift.group);
  }

  start(ctx: GameContext, site: Site, frame: SiteFrame, actors: Actor[], ground: (x: number, z: number) => number) {
    this.site = site;
    this.time = 0;
    this.pitch = 0;
    const inverse = frame.orientation.clone().invert();
    const ship = ctx.state.ship.position.clone().sub(frame.origin).applyQuaternion(inverse);
    const turn = inverse.clone().multiply(ctx.state.ship.orientation);
    this.door.copy(SHIP_DOOR_LOCAL).applyQuaternion(turn).add(ship);
    this.outward.set(this.door.x - ship.x, 0, this.door.z - ship.z);
    if (this.outward.lengthSq() < 0.01) this.outward.set(0, 0, -1);
    this.outward.normalize();
    this.foot.copy(this.door).addScaledVector(this.outward, BOOM);
    this.foot.y = ground(this.foot.x, this.foot.z) + 0.01;
    this.yaw = Math.atan2(-this.outward.x, -this.outward.z);

    this.obstacles = [{ x: ship.x, z: ship.z, r: SHIP_CLEARANCE, h: 56 }, ...(STRUCTURES[site.body] ?? [])];

    this.lift.group.position.set(this.foot.x, 0, this.foot.z);
    this.lift.group.rotation.set(0, this.yaw, 0);
    this.lift.boom.position.set(0, this.door.y + 2.45, BOOM / 2);

    const carriers = assignCarriers(actors);
    const walking = actors.filter((a) => !a.isBaby);
    this.members = walking.map((actor, i) => {
      const spread = ((i % 7) - 3) * 0.33 + (Math.random() - 0.5) * 0.2;
      const reach = 4.5 + Math.floor(i / 7) * 2.2 + Math.random();
      const direction = this.outward.clone().applyAxisAngle(UP, i === 0 ? 0 : spread);
      const member: Member = {
        actor, walker: createWalker(this.foot.x, this.foot.y, this.foot.z), yaw: this.yaw,
        release: i === 0 ? 0 : LIFT_SECONDS + 0.2 + i * 0.45,
        target: [this.foot.x + direction.x * reach, this.foot.z + direction.z * reach],
        pause: 0, speed: 1.2, held: [], landing: 0, impact: 0, float: 0, lean: 0, bend: 0, parent: null,
      };
      this.add(actor);
      member.held = (carriers.get(actor) ?? []).map((baby, n) => {
        baby.person.setHelmet(true);
        baby.setBodyVisible(true);
        holdBaby(actor, baby, n);
        return { baby, at: member.release + (i === 0 ? LIFT_SECONDS : 0) + 4 + n * 2.5 };
      });
      return member;
    });
    this.captain = this.members[0] ?? null;
    this.placeQuad(ctx, site, ground);
    if (this.captain) this.flight.wear(this.captain.actor, ctx.bodies[site.body], ground, this.obstacles, site.flatRadius);
    this.group.visible = true;
  }

  /** The position of the captain on the map of the site. */
  get place(): Place {
    const { x, z } = this.captain?.walker ?? this.foot;
    return { x, z };
  }

  /** Changes all heights when the ground gets a new center. */
  move({ rise }: GroundMove): void {
    this.flight.jet.shift(rise(this.flight.jet.x, this.flight.jet.z));
    for (const { walker, actor } of this.members) {
      const up = rise(walker.x, walker.z);
      walker.y += up;
      if (actor.group.parent === this.group) actor.group.position.y += up;
    }
    if (this.quad) this.quad.body.position.y += rise(this.quad.body.position.x, this.quad.body.position.z);
    const up = rise(this.foot.x, this.foot.z);
    this.foot.y += up;
    this.door.y += up;
    this.lift.boom.position.y += up;
  }

  /** Puts the captain and the quad at a place on the map of the site. */
  moveCaptain({ x, z }: Place, world: QuadWorld): void {
    if (!this.captain) return;
    this.time = Math.max(this.time, LIFT_SECONDS);
    Object.assign(this.captain.walker, createWalker(x, world.ground(x, z), z));
    this.quad?.body.place(x + 1.6, z - 1.4, this.yaw, world);
  }

  private add(actor: Actor) {
    this.group.add(actor.group);
    actor.group.scale.setScalar(1);
    actor.group.rotation.set(0, this.yaw, 0);
    actor.person.setHelmet(true);
    actor.setBodyVisible(true);
    actor.setShadow(false);
  }

  private putDown(carrier: Member, baby: Actor) {
    const forward = [-Math.sin(carrier.yaw), -Math.cos(carrier.yaw)] as const;
    const walker = createWalker(carrier.walker.x + forward[0] * 0.8, carrier.walker.y, carrier.walker.z + forward[1] * 0.8);
    this.add(baby);
    this.members.push({
      actor: baby, walker, yaw: carrier.yaw, release: 0, target: [walker.x + forward[0], walker.z + forward[1]],
      pause: 1.5, speed: 0.3, held: [], landing: 0, impact: 0, float: 0, lean: 0, bend: 0, parent: carrier,
    });
  }

  private placeQuad(ctx: GameContext, site: Site, ground: (x: number, z: number) => number) {
    this.driving = this.leaving = false;
    this.approach = null;
    this.seated = this.glance = 0;
    this.below.clear();
    this.quadPower = 0;
    this.parked = false;
    const drivable = SOILS[site.body] !== undefined;
    if (this.quad) this.quad.model.group.visible = drivable;
    if (!drivable || !this.captain) return;
    if (!this.quad) {
      this.quad = { body: new Quad(), model: new QuadModel() };
      this.group.add(this.quad.model.group);
    }
    const { mu, radius } = ctx.bodies[site.body];
    const gravity = quadGravity(mu / (radius * radius));
    const { x, z } = this.outward;
    this.quad.body.place(this.foot.x + x * 5.5 - z * 3.4, this.foot.z + z * 5.5 + x * 3.4, this.yaw + 0.35, { gravity, ground });
    this.fit = fitRider(this.captain.actor.person.dims);
    this.quad.model.setBar(this.fit.bar);
    this.quad.model.update(this.quad.body, gravity);
    headlightShadow.reset();
    headlightShadow.prepare();
  }

  private get canMount(): boolean {
    const { captain, quad } = this;
    if (!captain || !quad?.model.group.visible || this.time < LIFT_SECONDS || captain.held.length > 0 || this.flight.active) return false;
    const { position } = quad.body;
    return Math.hypot(captain.walker.x - position.x, captain.walker.z - position.z) < QUAD_REACH && Math.abs(captain.walker.y - position.y) < 1.5;
  }

  /** Gets on the quad when it is near, or stops the quad and gets off. A second call changes the direction. */
  toggleQuad(): void {
    if (this.driving) this.leaving = !this.leaving;
    else if (this.approach !== null) this.approach = null;
    else if (this.canMount) this.approach = 0;
  }

  /** True when the captain can start the jetpack. A captain who holds a baby cannot. */
  private get canFly(): boolean {
    return this.captain !== null && !this.driving && this.time >= LIFT_SECONDS && this.captain.held.length === 0;
  }

  /** Starts the jetpack, or lands. A second call during the landing stops it. */
  toggleJetpack(): void {
    const { flight, captain } = this;
    if (flight.active) flight.landing = !flight.landing;
    else if (captain && this.canFly) {
      this.approach = null;
      flight.start(captain.walker, { x: captain.walker.vx, y: captain.walker.vy, z: captain.walker.vz }, this.yaw);
    }
  }

  /** Flies with the jetpack. Structures and large rocks are walls below their top. */
  private fly(ctx: GameContext, member: Member, dt: number, ground: (x: number, z: number) => number, regolith: Regolith | null, rocks: RockField | null) {
    const { flight } = this;
    const { jet } = flight;
    const landed = flight.update(ctx.input, dt, this.obstacles, this.site!.flatRadius, regolith);
    const above = jet.y - ground(jet.x, jet.z);
    for (const o of this.obstacles) if (above < (o.h ?? 14) - 1) avoidCircle(jet, o.x, o.z, o.r);
    for (const rock of rocks?.solid(jet.x, jet.z) ?? []) if (above < rock.top) avoidCircle(jet, rock.x, rock.z, rock.r + 0.2);
    flight.show(member.actor, dt);
    this.yaw = member.yaw = jet.heading;
    member.float = member.lean = 0;
    Object.assign(member.walker, { x: jet.x, y: jet.y, z: jet.z, vx: jet.vx, vy: jet.vy, vz: jet.vz, grounded: false });
    if (!landed) return;
    Object.assign(member.walker, createWalker(jet.x, ground(jet.x, jet.z), jet.z));
    member.landing = 1;
    member.impact = 0.5;
    this.jumpHeld = true;
    regolith?.puff(jet.x, jet.z, 0, 0, 60);
  }

  /** The position and the turn of the quad without its pitch and roll, and with them. */
  private get quadPlace() {
    const { position, orientation, yaw } = this.quad!.body;
    const upright = new Quaternion().setFromAxisAngle(UP, yaw);
    return { position, orientation, upright };
  }

  private fromQuad(x: number, z: number): Vector3 {
    const { position, orientation } = this.quadPlace;
    return new Vector3(x, 0, z).applyQuaternion(orientation).add(position);
  }

  /** The side of the quad with free space. `first` is the side that the captain uses when both sides are free. */
  private freeSide(first: -1 | 1, rocks: RockField | null): -1 | 1 {
    const blocked = (side: number) => {
      const { x, z } = this.fromQuad(side * STAND_X, 0);
      return [...this.obstacles, ...(rocks?.solid(x, z) ?? [])].some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 0.3);
    };
    return blocked(first) && !blocked(-first) ? (first === 1 ? -1 : 1) : first;
  }

  /** Walks to the side of the quad. There the captain starts to get on. */
  private walkToQuad(member: Member, command: WalkCommand, dt: number, rocks: RockField | null) {
    const { walker } = member;
    const { position, orientation } = this.quadPlace;
    const local = new Vector3(walker.x, walker.y, walker.z).sub(position).applyQuaternion(orientation.clone().invert());
    const side = this.freeSide(local.x > 0 ? 1 : -1, rocks);
    const target = this.fromQuad(side * STAND_X, 0);
    const [dx, dz] = [target.x - walker.x, target.z - walker.z];
    const distance = Math.hypot(dx, dz);
    this.approach = (this.approach ?? 0) + dt;
    if ((distance < 0.16 || this.approach > APPROACH_SECONDS) && walker.grounded) {
      this.approach = null;
      this.driving = true;
      this.leaving = false;
      this.seated = 0;
      this.stand = { side, x: local.x, z: local.z, yaw: member.yaw - this.quad!.body.yaw };
      this.glance = Math.atan2(Math.sin(this.yaw - this.quad!.body.yaw), Math.cos(this.yaw - this.quad!.body.yaw));
      this.tilt.identity();
      return;
    }
    const speed = Math.min(1.7, 0.35 + distance * 2.2) / Math.max(distance, 0.01);
    command.vx = dx * speed;
    command.vz = dz * speed;
  }

  private getOff(member: Member, ground: (x: number, z: number) => number) {
    const { x, z } = member.actor.group.position;
    Object.assign(member.walker, createWalker(x, ground(x, z), z));
    member.yaw = this.quad!.body.yaw + this.stand.yaw;
    member.float = member.lean = 0;
    this.driving = this.leaving = false;
    this.jumpHeld = true;
  }

  /** True when the ground hides the Sun from a point `height` m above a place. */
  private isDark(ctx: GameContext, frame: SiteFrame, place: Vector3, height: number, ground: (x: number, z: number) => number): boolean {
    const sun = ctx.ephemeris.position('sun', ctx.state.time, new Vector3()).sub(frame.origin).normalize().applyQuaternion(frame.orientation.clone().invert());
    if (!this.site || (this.site.body !== 'moon' && !hasHillShade(this.site.body))) return sun.y < 0;
    if (sun.y < 0.005) return true;
    const flat = Math.hypot(sun.x, sun.z);
    for (let reach = 2; reach < 8000 && reach * sun.y < HIGHEST_HILL * flat; reach *= 1.12) {
      const at = place.y + height + (reach * sun.y) / flat;
      if (ground(place.x + (sun.x / flat) * reach, place.z + (sun.z / flat) * reach) > at) return true;
    }
    return false;
  }

  private updateQuad(ctx: GameContext, frame: SiteFrame, dt: number, world: QuadWorld, regolith: Regolith | null, rocks: RockField | null) {
    const { quad } = this;
    if (!this.site || !quad?.model.group.visible) return;
    const { input } = ctx;
    const { body, model } = quad;
    const active = this.driving && this.seated >= 1 && !this.leaving;
    body.update(active ? { drive: input.moveForward, steer: input.moveX, brake: input.jump } : { drive: 0, steer: 0, brake: true }, world, dt);

    const moving = { x: body.position.x, z: body.position.z, vx: body.velocity.x, vz: body.velocity.z };
    for (const o of this.obstacles) avoidCircle(moving, o.x, o.z, o.r + QUAD_CLEARANCE);
    const reach = QUAD_CLEARANCE * 0.8;
    const near = rocks?.solid(moving.x, moving.z) ?? [];
    for (const rock of this.below) if (!near.includes(rock) || Math.hypot(moving.x - rock.x, moving.z - rock.z) > rock.r + reach) this.below.delete(rock);
    for (const rock of near) {
      if (body.position.y > world.ground(rock.x, rock.z) + rock.top) this.below.add(rock);
      if (!this.below.has(rock)) avoidCircle(moving, rock.x, rock.z, rock.r + reach);
    }
    body.position.set(moving.x, body.position.y, moving.z);
    body.velocity.set(moving.vx, body.velocity.y, moving.vz);
    model.update(body, world.gravity);

    const { speed, yaw, steer } = body;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const slip = active ? Math.abs(input.moveForward) * Math.max(0, 1 - Math.abs(speed) / 4) : 0;
    this.dustDue += dt * (Math.abs(speed) * 55 + slip * 160);
    const amount = Math.floor(this.dustDue);
    this.dustDue -= amount;
    WHEEL_PLACES.forEach(([side, end], i) => {
      if (!body.wheels[i]!.grounded) return;
      const x = body.position.x + cos * side * HALF_TRACK + sin * end * HALF_BASE;
      const z = body.position.z - sin * side * HALF_TRACK + cos * end * HALF_BASE;
      const throwing = (Math.abs(speed) * 0.22 + slip * 1.6) * (Math.sign(speed) || 1);
      if (amount > 0) regolith?.spray(x, z, sin * throwing, Math.abs(throwing) * 0.8, cos * throwing, amount);
      this.rolled[i]! += Math.abs(speed) * dt;
      const back = Math.sign(speed) || 1;
      for (; this.rolled[i]! >= TRACK_LENGTH; this.rolled[i]! -= TRACK_LENGTH) {
        const behind = (this.rolled[i]! - TRACK_LENGTH) * back;
        if (end > 0 || Math.abs(steer) > 0.1) regolith?.track(x + sin * behind, z + cos * behind, yaw + (end < 0 ? steer : 0));
      }
    });

    this.parked ||= this.driving && this.seated >= 1;
    this.quadPower += (headlightPower(this.dark, this.driving, this.parked) - this.quadPower) * Math.min(1, dt * 5);
  }

  /** Points the lamps of the quad and of the helmets. The captain comes first, because the number of lamps has a limit. */
  private updateLamps(ctx: GameContext, dt: number, ground: (x: number, z: number) => number) {
    const hasLamps = this.site?.body !== 'earth';
    this.helmetPower += ((hasLamps && this.dark ? 1 : 0) - this.helmetPower) * Math.min(1, dt * 5);
    lighting.lamps.value = this.helmetPower;
    const lamps: Lamp[] = [];
    if (this.quad?.model.group.visible) {
      const place = new Matrix4().compose(this.quad.body.position, this.quad.body.orientation, new Vector3(1, 1, 1));
      const position = LAMP.clone().applyMatrix4(place);
      const direction = QUAD_LAMP.direction.clone().transformDirection(place);
      const shadow = headlightShadows(this.quadPower, Math.hypot(this.place.x - position.x, this.place.z - position.z));
      if (shadow > 0) headlightShadow.setHorizon(position, direction, ground, this.center);
      lamps.push({ position, direction, power: this.quadPower, reach: QUAD_LAMP.reach, shadow });
    }
    if (this.dark && this.flight.active) lamps.push(...this.flight.lamps(ctx.state.captain.height));
    for (const member of [...this.members].sort((a, b) => Number(b === this.captain) - Number(a === this.captain))) {
      const { group, person, isBaby } = member.actor;
      const eyes = member === this.captain && ctx.state.view === 'first-person';
      const yaw = eyes ? this.yaw : member.yaw;
      const pitch = eyes ? this.pitch : HELMET_LAMP.pitch;
      const direction = new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      const position = group.position.clone().addScaledVector(UP, person.dims.height * 0.95).addScaledVector(direction, 0.2);
      lamps.push({ position, direction, power: this.helmetPower * HELMET_LAMP.power * (isBaby ? 0.4 : 1), reach: HELMET_LAMP.reach });
    }
    setLamps(lamps);
  }

  /** Moves the captain on, to, and from the seat, and turns the view with the quad. */
  private ride(ctx: GameContext, member: Member, dt: number, ground: (x: number, z: number) => number, regolith: Regolith | null, rocks: RockField | null) {
    const { body } = this.quad!;
    const { input } = ctx;
    const { actor, walker } = member;
    const { dims } = actor.person;
    const before = this.seated;
    if (!this.leaving) this.seated = Math.min(1, before + dt / MOUNT_SECONDS);
    else if (before < 1 || (Math.abs(body.speed) < 0.15 && body.grounded)) {
      if (before >= 1) {
        const side = this.freeSide(-1, rocks);
        this.stand = { side, x: side * STAND_X, z: 0, yaw: side * 0.45 };
      }
      this.seated = Math.max(0, before - dt / DISMOUNT_SECONDS);
    }

    const { position, orientation, upright } = this.quadPlace;
    const inverse = orientation.clone().invert();
    const floor = (x: number, z: number) => {
      const at = this.fromQuad(x, z);
      return ground(at.x, at.z) - at.y;
    };
    const bar = barTurn(body);
    const { origin, yaw, tilt, reach } = mountFrame(dims, this.fit!, this.stand, this.seated, floor, bar, inverse.clone().multiply(upright));
    const place = origin.applyQuaternion(orientation).add(position);
    actor.group.position.copy(place);
    actor.group.quaternion.copy(upright).slerp(orientation, tilt).multiply(new Quaternion().setFromAxisAngle(UP, yaw));
    actor.animate({ motion: 'ride', phase: 0, time: this.time + member.release, reach, turn: bar });

    const arrives = (part: number) => (before - part) * (this.seated - part) <= 0 && before !== this.seated;
    if (arrives(PLANTS.step)) {
      const { x, z } = this.fromQuad(this.stand.side * STEP.x, STEP.z - dims.limb * 0.6);
      regolith?.step(x, z, body.yaw + yaw, dims.limb * 2.2, dims.limb * 3.5);
      regolith?.puff(x, z, 0, 0, 14);
      ctx.bus.send('footstep', { surface: stepSurface(this.site?.body ?? null), distance: 0, height: dims.height, pan: 0 });
    }
    if (!this.leaving && arrives(PLANTS.board)) ctx.bus.send('footstep', { surface: 'metal', distance: 0, height: dims.height, pan: 0 });

    this.glance -= input.lookX * 2.2 * dt;
    this.glanceHold = Math.abs(input.lookX) > 0.02 ? 1.2 : this.glanceHold - dt;
    if (this.glanceHold < 0 && (Math.abs(body.speed) > 1 || (this.seated < 1 && !this.leaving))) this.glance *= Math.exp(-dt * 2);
    this.glance = Math.atan2(Math.sin(this.glance), Math.cos(this.glance));
    const wanted = body.yaw + this.glance;
    const turn = Math.atan2(Math.sin(wanted - this.yaw), Math.cos(wanted - this.yaw));
    this.yaw += turn * (ctx.state.view === 'first-person' ? 1 : Math.min(1, dt * 5));
    const lying = orientation.clone().premultiply(upright.clone().invert());
    this.tilt.slerp(new Quaternion().slerp(lying, tilt), this.seated < 1 ? 1 : Math.min(1, dt * 9));

    Object.assign(walker, { x: place.x, y: place.y, z: place.z, vx: body.velocity.x, vy: body.velocity.y, vz: body.velocity.z, grounded: body.grounded });
    member.yaw = body.yaw + yaw;
    if (this.leaving && this.seated <= 0) this.getOff(member, ground);
  }

  /** `center` is the center of the ground on the map of the site. */
  update(ctx: GameContext, frame: SiteFrame, dt: number, ground: (x: number, z: number) => number, center: Place, regolith: Regolith | null, rocks: RockField | null) {
    this.center = center;
    const site = this.site;
    const captain = this.captain;
    if (!site) return;
    this.time += dt;
    const body = ctx.bodies[site.body];
    const real = body.mu / (body.radius * body.radius);
    const gravity = walkGravity(real);
    const descent = Math.min(1, this.time / LIFT_SECONDS);
    const eased = descent * descent * (3 - 2 * descent);
    const liftY = this.door.y + (this.foot.y - this.door.y) * eased;
    this.lift.platform.position.y = liftY;
    for (const cable of this.lift.cables) {
      const top = Math.max(this.door.y + 2.4, liftY + 1.05);
      cable.scale.y = top - liftY - 1.05;
      cable.position.y = (top + liftY + 1.05) / 2;
    }

    const world: WalkWorld = { gravity, ground };
    const { input } = ctx;

    this.updateQuad(ctx, frame, dt, { gravity: quadGravity(real), ground: rocks ? (x, z) => ground(x, z) + rocks.bump(x, z, this.below) : ground }, regolith, rocks);

    if (captain) {
      if (!this.driving && !this.flight.active) this.yaw -= input.lookX * 2.2 * dt;
      this.flight.setVisible(!this.driving);
      if (!this.flight.active) this.flight.show(captain.actor, dt);
      this.pitch = Math.min(1.3, Math.max(-1.2, this.pitch + input.lookY * 1.5 * dt));
    }

    for (const member of this.members) {
      const { actor, walker } = member;
      const out = this.time >= member.release;
      actor.group.visible = out;
      if (!out) continue;
      if (member === captain && this.driving) {
        this.ride(ctx, member, dt, ground, regolith, rocks);
        continue;
      }
      if (member === captain && this.flight.active) {
        this.fly(ctx, member, dt, ground, regolith, rocks);
        continue;
      }
      const riding = member === captain && this.time < LIFT_SECONDS;
      const command: WalkCommand = { vx: 0, vz: 0, jump: false };
      let facing = member.yaw;

      if (riding) {
        walker.y = liftY;
        facing = this.yaw;
      } else if (member === captain) {
        const right = input.moveX;
        const ahead = input.moveForward;
        const length = Math.max(1, Math.hypot(right, ahead));
        const speed = (topSpeed(gravity) * (ahead < 0 ? 0.75 : 1)) / length;
        const s = Math.sin(this.yaw);
        const c = Math.cos(this.yaw);
        command.vx = (-s * ahead + c * right) * speed;
        command.vz = (-c * ahead - s * right) * speed;
        command.jump = input.jump && !this.jumpHeld;
        this.jumpHeld = input.jump;
        if (length > 1 || right !== 0 || ahead !== 0 || command.jump) this.approach = null;
        if (this.approach !== null) this.walkToQuad(member, command, dt, rocks);
      } else {
        this.wander(member, command, dt, gravity);
      }

      const speedBefore = Math.hypot(walker.vx, walker.vz);
      if (!riding) {
        const before = walker.grounded;
        const fall = walker.vy;
        const heightBefore = walker.y;
        stepWalker(walker, command, world, dt);
        for (const o of this.obstacles) avoidCircle(walker, o.x, o.z, o.r);
        for (const rock of rocks?.solid(walker.x, walker.z) ?? []) avoidCircle(walker, rock.x, rock.z, rock.r + 0.2);
        const parked = this.quad?.model.group.visible ? this.quad.body.position : null;
        if (parked && Math.abs(parked.y - walker.y) < 1) avoidCircle(walker, parked.x, parked.z, 1.2);
        if (site.body === 'earth') guideFromSea(walker, site.flatRadius, dt);
        if (member !== captain) this.separate(member);
        if (before && walker.grounded) member.float += heightBefore - walker.y;
        member.float = Math.min(0.12, Math.max(-0.12, member.float * Math.exp(-dt * 9)));
        if (!before && walker.grounded && fall < -0.8) {
          member.landing = 1;
          member.impact = Math.min(1, -fall / JUMP_SPEED);
          regolith?.puff(walker.x, walker.z, walker.vx, walker.vz, 90);
        }
      }

      const speed = Math.hypot(walker.vx, walker.vz);
      const backwards = member === captain && input.moveForward < -0.1 && walker.vx * Math.sin(this.yaw) + walker.vz * Math.cos(this.yaw) > 0;
      if (speed > 0.15) facing = backwards ? Math.atan2(walker.vx, walker.vz) : Math.atan2(-walker.vx, -walker.vz);
      else if (member === captain && this.approach === null) facing = this.yaw;
      const delta = Math.atan2(Math.sin(facing - member.yaw), Math.cos(facing - member.yaw));
      member.yaw += delta * Math.min(1, dt * 10);
      if (member === captain && riding) member.yaw = facing;

      let motion: Motion = speed < 0.12 ? 'idle' : gravity < 4 && speed > 1.3 ? 'hop' : speed > 2.2 ? 'run' : 'walk';
      if (!walker.grounded && (motion !== 'hop' || walker.y - ground(walker.x, walker.z) > 0.25)) motion = 'air';
      if (actor.isBaby) motion = 'crawl';
      const previous = actor.phase;
      const { dims } = actor.person;
      const direction = backwards ? -1 : 1;
      const gait = motion === 'walk' || motion === 'run' || motion === 'hop' ? gaitOf(motion, dims, speed) : null;
      if (gait) actor.phase += (speed * dt * direction) / gait.cycle;
      else if (motion === 'crawl' && speed >= 0.05) actor.phase += (speed * dt) / cycleLength('crawl', dims, speed);

      const side = gait && walker.grounded ? footContact(previous, actor.phase, gait.stance) : 0;
      if (side) {
        const forward = contactForward(motion as 'walk' | 'run' | 'hop', dims, speed) * direction;
        const x = walker.x + Math.cos(member.yaw) * side * dims.hip - Math.sin(member.yaw) * forward;
        const z = walker.z - Math.sin(member.yaw) * side * dims.hip - Math.cos(member.yaw) * forward;
        if (member === captain) ctx.bus.send('footstep', { surface: stepSurface(this.site?.body ?? null), distance: 0, height: dims.height, pan: side * 0.1 });
        regolith?.step(x, z, member.yaw, dims.limb * 2.2, dims.limb * 3.5);
        regolith?.puff(x, z, walker.vx, walker.vz, motion === 'hop' ? 34 : 14);
      }

      member.landing = Math.max(0, member.landing - dt / (0.25 + 0.2 * member.impact));
      const push = dt > 0 ? ((speed - speedBefore) / dt) * direction : 0;
      member.lean += (Math.min(0.22, Math.max(-0.22, push * 0.05)) - member.lean) * Math.min(1, dt * 9);
      const sin = Math.sin(member.yaw);
      const cos = Math.cos(member.yaw);
      const floor = (forward: number, right: number) => ground(walker.x + cos * right - sin * forward, walker.z - sin * right - cos * forward) - walker.y - member.float;
      member.bend = Math.max(0, member.bend - dt);
      actor.animate({ motion, phase: actor.phase, speed, time: this.time + member.release, climb: walker.vy, carrying: member.held.length > 0, bow: Math.sin((member.bend / BEND_SECONDS) * Math.PI), crouch: Math.sin(member.landing * Math.PI) * member.impact, lean: member.lean, floor: riding ? undefined : floor });
      actor.group.position.set(walker.x, walker.y + member.float, walker.z);
      actor.group.rotation.set(0, member.yaw, 0);
      for (const { baby } of member.held) baby.animate({ motion: 'held', phase: 0, time: this.time });

      const next = member.held[member.held.length - 1];
      if (next && this.time > next.at && walker.grounded && (member === captain || speed < 2)) {
        member.held.pop();
        member.bend = BEND_SECONDS;
        member.pause = 3;
        this.putDown(member, next.baby);
      }
    }

    const c = this.captain;
    if (c) {
      const { captain: out } = ctx.state;
      const riding = this.time < LIFT_SECONDS;
      if (this.driving) out.position.copy(c.actor.group.position);
      else out.position.set(c.walker.x, c.walker.y + c.float, c.walker.z);
      out.position.applyQuaternion(frame.orientation).add(frame.origin);
      out.velocity.set(c.walker.vx, c.walker.vy, c.walker.vz).applyQuaternion(frame.orientation).add(frame.velocity);
      out.orientation.copy(frame.orientation).multiply(new Quaternion().setFromAxisAngle(UP, this.yaw));
      if (this.driving && this.quad) {
        const look = this.yaw - this.quad.body.yaw;
        out.orientation.copy(frame.orientation).multiply(new Quaternion().setFromAxisAngle(UP, this.quad.body.yaw)).multiply(this.tilt).multiply(new Quaternion().setFromAxisAngle(UP, look));
      }
      this.shadeCheck -= dt;
      if (this.shadeCheck <= 0) {
        this.shadeCheck = 0.3;
        this.dark = this.isDark(ctx, frame, new Vector3(c.walker.x, c.walker.y, c.walker.z), c.actor.person.dims.height, ground);
      }
      out.sunlit = !this.dark;
      out.quad = this.driving ? 'driving' : this.canMount ? 'near' : null;
      out.jetpack = this.flight.active ? (this.flight.landing ? 'landing' : 'flying') : this.canFly ? 'ready' : null;
      out.jets = this.flight.output;
      out.height = Math.max(0, c.walker.y - ground(c.walker.x, c.walker.z));
      out.lookPitch = this.pitch;
      out.grounded = riding || c.walker.grounded;
      c.actor.setBodyVisible(ctx.state.view !== 'first-person');
    }
    this.updateLamps(ctx, dt, ground);
    this.group.quaternion.copy(frame.orientation);
    this.group.eye = ctx.cameraPosition;
    this.group.world.copy(frame.origin);
  }

  /** Gives a crew member a new place to walk to now and then. */
  private wander(member: Member, command: WalkCommand, dt: number, gravity: number) {
    const { walker, actor } = member;
    const dx = member.target[0] - walker.x;
    const dz = member.target[1] - walker.z;
    const distance = Math.hypot(dx, dz);
    if (member.pause > 0) {
      member.pause -= dt;
      return;
    }
    if (distance < (actor.isBaby ? 0.2 : 0.7)) {
      member.pause = 1 + Math.random() * 5;
      const home = member.parent?.walker;
      const cx = home ? home.x : this.foot.x + this.outward.x * 9;
      const cz = home ? home.z : this.foot.z + this.outward.z * 9;
      const radius = home ? 1.8 : 6 + Math.min(14, this.members.length);
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      member.target = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      const young = actor.person.member.type.startsWith('kid') || actor.person.member.type.startsWith('teen');
      member.speed = actor.isBaby ? 0.3 : young && Math.random() < 0.45 ? 2.4 : 0.9 + Math.random() * 0.6;
      return;
    }
    const slow = Math.min(1, distance);
    command.vx = (dx / distance) * member.speed * slow;
    command.vz = (dz / distance) * member.speed * slow;
    for (const o of this.obstacles) {
      const ox = walker.x - o.x;
      const oz = walker.z - o.z;
      const d = Math.hypot(ox, oz);
      if (d > o.r + 2 || d < 0.01) continue;
      const push = 1.6 * (1 - (d - o.r) / 2);
      const side = ox * command.vz - oz * command.vx > 0 ? 1 : -1;
      command.vx += ((ox - oz * side) / d) * push;
      command.vz += ((oz + ox * side) / d) * push;
    }
    command.jump = !actor.isBaby && walker.grounded && Math.random() < dt * (gravity < 4 ? 0.12 : 0.025);
  }

  private separate(member: Member) {
    const { walker } = member;
    for (const other of this.members) {
      if (other === member || this.time < other.release) continue;
      const room = member.actor.isBaby || other.actor.isBaby ? 0.7 : 0.75;
      if (Math.abs(walker.y - other.walker.y) < 1) avoidCircle(walker, other.walker.x, other.walker.z, room);
    }
  }

  stop() {
    this.flight.takeOff();
    this.approach = null;
    this.driving = this.leaving = false;
    this.quadPower = this.helmetPower = lighting.lamps.value = 0;
    setLamps([]);
    for (const member of this.members) {
      member.actor.group.removeFromParent();
      member.actor.group.visible = true;
      member.actor.setBodyVisible(true);
      for (const { baby } of member.held) baby.group.removeFromParent();
    }
    this.members = [];
    this.captain = null;
    this.site = null;
    this.group.visible = false;
  }
}
