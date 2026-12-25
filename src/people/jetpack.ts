/** The air and the ground around a jetpack, in a local frame of the ground. +Y is up. */
export interface FlyWorld {
  /** Gravity in m/s². */
  gravity: number;
  /** Mean radius of the body in m. */
  radius: number;
  /** Density of the air in kg/m³. Zero in a vacuum. */
  density: number;
  ground(x: number, z: number): number;
  /** False where nobody can stand, such as on water or on a roof. `undefined` means that all places are good. */
  landable?(x: number, z: number): boolean;
}

export interface FlyCommand {
  /** From -1 (backward) to 1 (forward). */
  forward: number;
  /** From -1 (left) to 1 (right). */
  turn: number;
  up: boolean;
  /** Goes down and lands softly. `up` has priority. */
  down: boolean;
  /** A sideways velocity in m/s that the control system adds, to go away from a bad landing place. */
  drift?: { x: number; z: number };
}

/** The mass of the captain with the suit and the jetpack, in kg. */
export const FLY_MASS = 150;
/** The highest speed in m/s that the control system permits. */
export const FLY_SPEED = 70;
/** The largest height above the ground in m. */
export const CEILING = 1500;
/** The speed in m/s at which the boots touch the ground. */
export const TOUCHDOWN_SPEED = 0.8;

const WING_AREA = 1.4;
const WING_LIFT = 1.5;
/** Drag area in m². */
const DRAG_AREA = 0.35;
/** The largest horizontal acceleration of the jets, in m/s². */
const PUSH = 8;
/** The part of the speed of a circular orbit that the control system permits. */
const ORBIT_PART = 0.5;
const CLIMB = 12;
/** The smallest downward acceleration in m/s² that the jetpack reaches. In low gravity, small jets push down. */
const PULL = 3;
const TURN_RATE = 1.1;
const CLEARANCE = 6;
/** The height in m that it keeps above a place where nobody can stand. */
const HOVER = 2;
/** The time in s that the control system looks ahead for hills. */
const LOOK_AHEAD = 3;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The lowest speed in m/s at which the wings carry the full weight. Infinite in a vacuum. */
export function wingSpeed(world: Pick<FlyWorld, 'gravity' | 'density'>): number {
  return Math.sqrt((2 * FLY_MASS * world.gravity) / (world.density * WING_AREA * WING_LIFT));
}

/** The highest speed in m/s near the ground. It stays far below the speed of an orbit, so that nobody leaves a small moon. */
export function speedLimit(world: Pick<FlyWorld, 'gravity' | 'radius'>): number {
  return Math.min(FLY_SPEED, ORBIT_PART * Math.sqrt(world.gravity * world.radius));
}

/** True where the wings can carry the captain at a speed that the jetpack reaches. */
export function hasWings(world: Pick<FlyWorld, 'gravity' | 'density' | 'radius'>): boolean {
  return wingSpeed(world) < speedLimit(world) * 0.8;
}

/** The flight of the captain with the jetpack. Without a command, it holds its height and stops. */
export class Jetpack {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** The direction of the flight in rad. Zero is -Z, and a positive value turns to the left. */
  heading = 0;
  /** The roll in a turn, in rad. A positive value lowers the right side. */
  bank = 0;
  /** From 0 (folded) to 1 (open). */
  wings = 0;
  /** The part of the weight that the wings carry, from 0 to 1. */
  lift = 0;
  /** The acceleration from the jets in m/s². */
  readonly jets = { x: 0, y: 0, z: 0 };
  grounded = true;
  private rate = 0;
  private hold = 0;
  /** True after a command to rise or go down, until the vertical movement stops. */
  private settling = false;

  place(x: number, y: number, z: number, heading: number, velocity = { x: 0, y: 0, z: 0 }): void {
    Object.assign(this, { x, y, z, heading, vx: velocity.x, vy: velocity.y, vz: velocity.z, bank: 0, wings: 0, lift: 0, rate: 0, hold: y, settling: false, grounded: false });
    this.jets.x = this.jets.y = this.jets.z = 0;
  }

  /** Changes the height when the ground gets a new center. */
  shift(up: number): void {
    this.y += up;
    this.hold += up;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  update(command: FlyCommand, world: FlyWorld, dt: number): void {
    const count = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < count; i++) this.step(command, world, dt / count);
  }

  private step(command: FlyCommand, world: FlyWorld, dt: number) {
    const { gravity, density } = world;
    const limit = speedLimit(world);
    const floor = world.ground(this.x, this.z);
    if (this.grounded && !command.up) {
      this.vx = this.vy = this.vz = this.bank = this.lift = 0;
      this.jets.x = this.jets.y = this.jets.z = 0;
      this.wings = Math.max(0, this.wings - dt * 1.5);
      this.y = this.hold = floor;
      return;
    }
    this.grounded = false;

    const speed = this.speed;
    this.rate += ((command.turn * TURN_RATE) / (1 + speed / 60) - this.rate) * Math.min(1, dt * 5);
    this.heading -= this.rate * dt;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const wanted = command.forward * limit * (command.forward < 0 ? 0.3 : 1);
    const drag = (0.5 * density * DRAG_AREA * Math.hypot(speed, this.vy)) / FLY_MASS;
    let ax = (-sin * wanted + (command.drift?.x ?? 0) - this.vx) * 1.2 + drag * this.vx;
    let az = (-cos * wanted + (command.drift?.z ?? 0) - this.vz) * 1.2 + drag * this.vz;
    const push = Math.hypot(ax, az);
    if (push > PUSH) {
      ax *= PUSH / push;
      az *= PUSH / push;
    }

    const stall = wingSpeed(world);
    const open = hasWings(world) && speed > stall * 0.6;
    this.wings = clamp(this.wings + (open ? dt : -dt) * 1.5, 0, 1);
    this.lift = this.wings * Math.min(1, (speed / stall) ** 2);
    const bank = clamp((this.rate * speed) / Math.max(gravity, 1), -0.7, 0.7);
    this.bank += (bank - this.bank) * Math.min(1, dt * 3);

    const climb = Math.min(CLIMB, limit);
    const landable = world.landable?.(this.x, this.z) ?? true;
    const height = this.y - floor - (landable ? 0 : HOVER);
    let rise: number;
    if (command.up) rise = climb;
    else if (command.down) rise = landable || height > 1 ? -Math.min(climb, TOUCHDOWN_SPEED + Math.max(0, height - 0.3) * 0.5) : -height;
    else if (this.settling) rise = 0;
    else rise = clamp((this.hold - this.y) * 0.8, -climb, climb);
    if (!command.down) {
      for (let t = 0; t <= LOOK_AHEAD; t += 0.5) {
        const need = world.ground(this.x + this.vx * t, this.z + this.vz * t) + Math.min(CLEARANCE, speed * 0.6) - this.y;
        if (need > 0) rise = Math.max(rise, Math.min(need / Math.max(t, 0.5), 45));
      }
    }
    rise = Math.min(rise, (floor + CEILING - this.y) * 0.5);
    if (command.up || command.down) this.settling = true;
    else if (this.settling && Math.abs(this.vy) < 0.05) this.settling = false;
    else if (!this.settling) this.hold = Math.max(this.hold, floor + Math.min(CLEARANCE, speed * 0.6));
    if (this.settling) this.hold = this.y;

    const weight = gravity * (1 - this.lift);
    const ay = Math.max(clamp((rise - this.vy) * 4, -Math.max(gravity, PULL), 30) + weight + drag * this.vy, Math.min(0, weight - PULL));
    this.jets.x = ax;
    this.jets.y = ay;
    this.jets.z = az;
    this.vx += (ax - drag * this.vx) * dt;
    this.vy += (ay - weight - drag * this.vy) * dt;
    this.vz += (az - drag * this.vz) * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    const under = world.ground(this.x, this.z);
    if (this.y > under) return;
    this.y = under;
    this.vy = Math.max(0, this.vy);
    if (command.down && landable) this.grounded = true;
  }
}
