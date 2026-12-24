import { BoxGeometry, CylinderGeometry, Group, Mesh, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../core/types';
import type { Site, SiteFrame } from '../core/sites';
import { EARTH_LANDING_SPOT, SHIP_DOOR_LOCAL, TOWER_POSITION } from '../vehicle/layout';
import { Anchored } from './anchored';
import { assignCarriers, holdBaby, type Actor } from './cast';
import { shellMaterial } from './materials';
import { avoidCircle, createWalker, guideBack, stepWalker, topSpeed, type Walker, type WalkCommand, type WalkWorld } from './physics';
import { cycleLength, footContact, type Motion } from './pose';
import type { Regolith } from './terrain';
import { coastline } from './terrain-height';

const UP = new Vector3(0, 1, 0);
const LIFT_SECONDS = 4;
const BEND_SECONDS = 1.1;
const SHIP_CLEARANCE = 7;
/** The distance in m from the door to the lift. It keeps the walk camera out of the hull. */
const BOOM = 6.2;
/** The structures of the launch sites that block the way. See the site files of the vehicle module. */
const STRUCTURES: Record<'earth' | 'moon', Circle[]> = {
  earth: [
    { x: TOWER_POSITION.x, z: TOWER_POSITION.z, r: 8 }, { x: 0, z: 0, r: 9 }, { x: EARTH_LANDING_SPOT.x, z: EARTH_LANDING_SPOT.z, r: 6 },
    { x: 120, z: -55, r: 6 }, { x: 124, z: -40, r: 6 }, { x: 120, z: -25, r: 6 }, { x: -68, z: 22, r: 8 },
  ],
  moon: [
    { x: 62, z: -18, r: 9 }, { x: 64, z: 8, r: 8 }, { x: 78, z: -4, r: 10 }, { x: 58, z: 34, r: 9 }, { x: 80, z: 24, r: 7 },
    { x: -55, z: -20, r: 4 }, { x: -58, z: -8, r: 4 }, { x: -55, z: 4, r: 4 },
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
  /** Remaining seconds of the bend that puts a baby down. */
  bend: number;
  parent: Member | null;
}

interface Circle {
  x: number;
  z: number;
  r: number;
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
  return { group, platform, cables, boom };
}

/** Turns a walker back to land before the water becomes deeper than the boots. */
function guideFromSea(walker: Walker, flatRadius: number, dt: number) {
  const limit = coastline(walker.z, flatRadius) + 8;
  if (walker.x > limit) walker.vx = Math.min(walker.vx, walker.vx - (walker.x - limit) * 6 * dt);
}

/** The walk outside the landed ship. All positions are in the site frame. */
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

    this.obstacles = [{ x: ship.x, z: ship.z, r: SHIP_CLEARANCE }, ...STRUCTURES[site.body === 'earth' ? 'earth' : 'moon']];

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
        pause: 0, speed: 1.2, held: [], bend: 0, parent: null,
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
    this.group.visible = true;
  }

  private add(actor: Actor) {
    this.group.add(actor.group);
    actor.group.scale.setScalar(1);
    actor.group.rotation.set(0, this.yaw, 0);
    actor.person.setHelmet(true);
    actor.setBodyVisible(true);
  }

  private putDown(carrier: Member, baby: Actor) {
    const forward = [-Math.sin(carrier.yaw), -Math.cos(carrier.yaw)] as const;
    const walker = createWalker(carrier.walker.x + forward[0] * 0.8, carrier.walker.y, carrier.walker.z + forward[1] * 0.8);
    this.add(baby);
    this.members.push({
      actor: baby, walker, yaw: carrier.yaw, release: 0, target: [walker.x + forward[0], walker.z + forward[1]],
      pause: 1.5, speed: 0.3, held: [], bend: 0, parent: carrier,
    });
  }

  update(ctx: GameContext, frame: SiteFrame, dt: number, ground: (x: number, z: number) => number, regolith: Regolith | null) {
    const site = this.site;
    const captain = this.captain;
    if (!site) return;
    this.time += dt;
    const body = ctx.bodies[site.body];
    const gravity = body.mu / (body.radius * body.radius);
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

    if (captain) {
      this.yaw -= input.lookX * 2.2 * dt;
      this.pitch = Math.min(1.3, Math.max(-1.2, this.pitch + input.lookY * 1.5 * dt));
    }

    for (const member of this.members) {
      const { actor, walker } = member;
      const out = this.time >= member.release;
      actor.group.visible = out;
      if (!out) continue;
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
        const turn = Math.hypot(right, ahead) > 0.1 ? Math.atan2(-right, Math.abs(ahead) + 0.001) * (ahead < -0.1 ? -0.5 : 0.6) : 0;
        facing = this.yaw + turn;
      } else {
        this.wander(member, command, dt, gravity);
      }

      if (!riding) {
        const before = walker.grounded;
        const fall = walker.vy;
        stepWalker(walker, command, world, dt);
        if (member === captain) guideBack(walker, 0, 0, site.body === 'earth' ? 1900 : 1000, dt);
        for (const o of this.obstacles) avoidCircle(walker, o.x, o.z, o.r);
        if (site.body === 'earth') guideFromSea(walker, site.flatRadius, dt);
        if (member !== captain) this.separate(member);
        if (regolith && !before && walker.grounded && fall < -0.8) regolith.puff(walker.x, walker.y, walker.z, walker.vx, walker.vz, 24);
      }

      const speed = Math.hypot(walker.vx, walker.vz);
      if (member !== captain && speed > 0.1) facing = Math.atan2(-walker.vx, -walker.vz);
      const delta = Math.atan2(Math.sin(facing - member.yaw), Math.cos(facing - member.yaw));
      member.yaw += delta * Math.min(1, dt * 10);
      if (member === captain && riding) member.yaw = facing;

      let motion: Motion = speed < 0.12 ? 'idle' : gravity < 4 && speed > 1.3 ? 'hop' : speed > 2.2 ? 'run' : 'walk';
      if (!walker.grounded && (motion !== 'hop' || walker.y - ground(walker.x, walker.z) > 0.25)) motion = 'air';
      if (actor.isBaby) motion = 'crawl';
      const backwards = member === captain && input.moveForward < -0.1;
      const previous = actor.phase;
      const cycle = cycleLength(motion, actor.person.dims, speed);
      if (motion !== 'idle' && motion !== 'air') actor.phase += (speed * dt * (backwards ? -1 : 1)) / cycle;
      if (actor.isBaby && speed < 0.05) actor.phase = previous;

      const touch = walker.grounded && motion !== 'idle' && !actor.isBaby && footContact(previous, actor.phase);
      if (touch && member === captain) ctx.bus.send('footstep', { surface: regolith ? 'regolith' : 'grass', distance: 0, height: actor.person.dims.height, pan: Math.floor(actor.phase * 2 - 0.5) % 2 ? 0.1 : -0.1 });
      if (regolith && touch) {
        const side = Math.floor(actor.phase * 2 - 0.5) % 2 ? 1 : -1;
        const x = walker.x + Math.cos(member.yaw) * side * actor.person.dims.hip - Math.sin(member.yaw) * 0.15;
        const z = walker.z - Math.sin(member.yaw) * side * actor.person.dims.hip - Math.cos(member.yaw) * 0.15;
        regolith.step(x, ground(x, z), z, member.yaw);
        regolith.puff(x, ground(x, z), z, walker.vx, walker.vz, motion === 'hop' ? 9 : 4);
      }

      member.bend = Math.max(0, member.bend - dt);
      actor.animate({ motion, phase: actor.phase, speed, time: this.time + member.release, climb: walker.vy, carrying: member.held.length > 0, bow: Math.sin((member.bend / BEND_SECONDS) * Math.PI) });
      actor.group.position.set(walker.x, walker.y, walker.z);
      actor.group.rotation.set(0, member.yaw, 0);
      actor.setShadow(riding ? 0 : walker.y - ground(walker.x, walker.z));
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
      out.position.set(c.walker.x, c.walker.y, c.walker.z).applyQuaternion(frame.orientation).add(frame.origin);
      out.velocity.set(c.walker.vx, c.walker.vy, c.walker.vz).applyQuaternion(frame.orientation).add(frame.velocity);
      out.orientation.copy(frame.orientation).multiply(new Quaternion().setFromAxisAngle(UP, this.yaw));
      out.lookPitch = this.pitch;
      out.grounded = riding || c.walker.grounded;
      c.actor.setBodyVisible(ctx.state.view !== 'first-person');
    }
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
