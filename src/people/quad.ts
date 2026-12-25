/** The motion of the quad. Positions are in the site frame. Local +Y is up and local -Z is forward. */
import { Euler, Quaternion, Vector3 } from 'three';

export const WHEEL_RADIUS = 0.38;
/** Half of the distance between the left and the right wheels, and between the front and the rear wheels, in m. */
export const HALF_TRACK = 0.6;
export const HALF_BASE = 0.82;
/** The highest speeds in m/s. */
export const QUAD_SPEED = 11;
export const QUAD_REVERSE = 3;
/** The travel of the suspension in m, from the lowest wheel position to the stop. */
export const TRAVEL = 0.34;
/** The radius in m of the circle that rocks and structures cannot enter. */
export const QUAD_CLEARANCE = 1.15;

const STEP = 1 / 240;
/** Spring and damper of one wheel, for each kg of the full quad. */
const SPRING = 13;
const DAMPER = 2.1;
const STOP_SPRING = 90;
/** The square of the radius of gyration in m². */
const PITCH_INERTIA = 0.55;
const ROLL_INERTIA = 0.34;
const CENTER_HEIGHT = 0.5;
const MAX_STEER = 0.52;
const MAX_TILT = 0.85;
/** The part of the front steering angle that the rear wheels turn in the opposite direction. */
export const REAR_STEER = 0.4;

export interface QuadCommand {
  /** From -1 (backward) to 1 (forward). */
  drive: number;
  /** From -1 (left) to 1 (right). */
  steer: number;
  brake: boolean;
}

export interface QuadWorld {
  /** Gravity in m/s². */
  gravity: number;
  /** The height of the ground, with the small rocks. */
  ground(x: number, z: number): number;
}

export interface Wheel {
  /** The height in m of the wheel above its lowest position. */
  lift: number;
  /** The rotation in rad. */
  spin: number;
  grounded: boolean;
}

/** The order of the wheels is front left, front right, rear left, and rear right. */
export const WHEEL_PLACES = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

export class Quad {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly orientation = new Quaternion();
  yaw = 0;
  pitch = 0;
  roll = 0;
  steer = 0;
  readonly wheels: Wheel[] = WHEEL_PLACES.map(() => ({ lift: 0, spin: 0, grounded: true }));
  private yawRate = 0;
  private pitchRate = 0;
  private rollRate = 0;
  private heights: number[] | null = null;
  private corner = new Vector3();
  private euler = new Euler(0, 0, 0, 'YXZ');

  /** The speed forward in m/s. */
  get speed(): number {
    return -this.velocity.x * Math.sin(this.yaw) - this.velocity.z * Math.cos(this.yaw);
  }

  get grounded(): boolean {
    return this.wheels.some((wheel) => wheel.grounded);
  }

  /** The height of a wheel above its lowest position, when the quad stands still. */
  restLift(gravity: number): number {
    return gravity / 4 / SPRING;
  }

  place(x: number, z: number, yaw: number, world: QuadWorld): void {
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = this.roll = this.steer = this.yawRate = this.pitchRate = this.rollRate = 0;
    this.position.set(x, world.ground(x, z), z);
    this.lieOn(world);
    this.heights = null;
    for (let i = 0; i < 480; i++) this.step({ drive: 0, steer: 0, brake: true }, world, STEP);
  }

  /** Tilts the quad to the ground below its wheels, so that a slope does not throw it up. */
  private lieOn(world: QuadWorld): void {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const heights = WHEEL_PLACES.map(([side, end]) => {
      const lx = side * HALF_TRACK;
      const lz = end * HALF_BASE;
      return this.under(world, this.position.x + cos * lx + sin * lz, this.position.z - sin * lx + cos * lz);
    });
    const { along, across } = this.slope(heights);
    const tilt = (rise: number) => Math.min(MAX_TILT, Math.max(-MAX_TILT, Math.atan(rise)));
    this.pitch = tilt(along);
    this.roll = tilt(across);
    this.position.y = heights.reduce((sum, height) => sum + height, 0) / heights.length;
  }

  update(command: QuadCommand, world: QuadWorld, dt: number): void {
    if (dt <= 0) return;
    const count = Math.max(1, Math.ceil(dt / STEP));
    for (let i = 0; i < count; i++) this.step(command, world, dt / count);
  }

  /** The ground under a round wheel. The front and the rear of the wheel touch a step before its center does. */
  private under(world: QuadWorld, x: number, z: number): number {
    let height = -Infinity;
    for (const reach of [-0.24, 0, 0.24]) {
      const rise = WHEEL_RADIUS - Math.sqrt(WHEEL_RADIUS ** 2 - reach ** 2);
      height = Math.max(height, world.ground(x - Math.sin(this.yaw) * reach, z - Math.cos(this.yaw) * reach) - rise);
    }
    return height;
  }

  private step(command: QuadCommand, world: QuadWorld, dt: number): void {
    const { position: p, velocity: v, wheels, corner } = this;
    this.orientation.setFromEuler(this.euler.set(this.pitch, this.yaw, this.roll));
    const rest = this.restLift(world.gravity);

    let lift = 0;
    let pitchTurn = 0;
    let rollTurn = 0;
    let contacts = 0;
    const heights = [0, 0, 0, 0];
    const earlier = this.heights;
    WHEEL_PLACES.forEach(([side, end], i) => {
      const wheel = wheels[i]!;
      const lx = side * HALF_TRACK;
      const lz = end * HALF_BASE;
      corner.set(lx, -rest, lz).applyQuaternion(this.orientation).add(p);
      const ground = this.under(world, corner.x, corner.z);
      heights[i] = ground;
      const depth = ground - corner.y;
      const before = wheel.lift;
      wheel.lift = Math.min(TRAVEL, Math.max(0, depth));
      wheel.grounded = depth > 0;
      if (!wheel.grounded) {
        wheel.lift = Math.max(0, before - dt * 1.2);
        return;
      }
      contacts++;
      const rising = earlier ? (ground - earlier[i]!) / dt : 0;
      const rate = Math.min(3, Math.max(-3, rising - (v.y + this.pitchRate * -lz + this.rollRate * lx)));
      const stop = STOP_SPRING * Math.max(0, depth - TRAVEL) * (rate > 0 ? 1 : 0.25);
      const force = Math.max(0, SPRING * wheel.lift + DAMPER * rate + stop);
      lift += force;
      pitchTurn -= force * lz;
      rollTurn += force * lx;
    });
    this.heights = heights;
    const contact = contacts / 4;

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const along = -v.x * sin - v.z * cos;
    const across = v.x * cos - v.z * sin;
    const wanted = command.drive > 0 ? command.drive * QUAD_SPEED : command.drive * QUAD_REVERSE;
    const grip = lift * 1.1 + 2.4 * contact;
    let push = -along * 0.35;
    if (command.brake) push = -along * 12;
    else if (command.drive !== 0) {
      const slowing = along * wanted < 0 || Math.abs(along) > Math.abs(wanted);
      push = (wanted - along) * (slowing ? 4 : 1.1);
    } else if (Math.abs(along) < 0.4) push = -along * 12;
    let side = -across * 14;
    const rises = this.slope(heights);
    if (command.brake || (command.drive === 0 && Math.abs(along) < 0.4)) push += rises.along * lift;
    side += rises.across * lift;
    const need = Math.hypot(push, side);
    const k = need > grip ? grip / need : 1;
    push *= k;
    side *= k;
    push -= rises.along * lift;
    side -= rises.across * lift;

    v.x += (-sin * push + cos * side) * dt;
    v.z += (-cos * push - sin * side) * dt;
    v.y += (lift - world.gravity) * dt;
    p.addScaledVector(v, dt);

    const limit = MAX_STEER / (1 + (along * along) / 38);
    this.steer += (-command.steer * limit - this.steer) * Math.min(1, dt * 7);
    if (contacts > 0) {
      const turn = (along * Math.tan(this.steer) * (1 + REAR_STEER)) / (2 * HALF_BASE);
      const most = grip / Math.max(1, Math.abs(along));
      this.yawRate += (Math.min(most, Math.max(-most, turn)) - this.yawRate) * Math.min(1, dt * 10 * contact);
    }
    this.yaw += this.yawRate * dt;

    pitchTurn += push * k * CENTER_HEIGHT * 0.5 * contact;
    rollTurn += side * k * CENTER_HEIGHT * 0.35 * contact;
    const calm = contacts === 0 ? 1.4 : 0.6;
    const level = contacts === 0 ? 1.6 : 0;
    this.pitchRate += (pitchTurn / PITCH_INERTIA - this.pitchRate * calm - this.pitch * level) * dt;
    this.rollRate += (rollTurn / ROLL_INERTIA - this.rollRate * calm - this.roll * level) * dt;
    this.pitch += this.pitchRate * dt;
    this.roll += this.rollRate * dt;
    for (const [angle, rate] of [['pitch', 'pitchRate'], ['roll', 'rollRate']] as const) {
      if (Math.abs(this[angle]) <= MAX_TILT) continue;
      this[angle] = Math.sign(this[angle]) * MAX_TILT;
      this[rate] = 0;
    }

    for (const wheel of wheels) {
      const slip = wheel.grounded && !command.brake ? command.drive * Math.max(0, 1 - Math.abs(along) / 4) * 1.5 : 0;
      wheel.spin -= ((along + slip) / WHEEL_RADIUS) * dt;
    }
  }

  /** The rise of the ground for each m forward and to the right. */
  private slope(heights: number[]): { along: number; across: number } {
    const [a, b, c, d] = heights as [number, number, number, number];
    const limit = (value: number) => Math.min(0.9, Math.max(-0.9, value));
    return { along: limit((a + b - c - d) / (4 * HALF_BASE)), across: limit((b + d - a - c) / (4 * HALF_TRACK)) };
  }
}
