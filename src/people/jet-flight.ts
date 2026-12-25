import { Quaternion, Vector3 } from 'three';
import { airFactor } from '../core/air';
import type { Lamp } from '../core/lamps';
import { sampleAtmosphere } from '../flight/atmosphere';
import type { BodyData, ControlInput } from '../core/types';
import { glowTexture } from '../vehicle/textures';
import type { Actor } from './cast';
import { hasWings, Jetpack, type FlyWorld } from './jetpack';
import { JetpackModel } from './jetpack-model';
import type { Regolith } from './terrain';
import { coastline, type Place } from './terrain-height';

/** A structure that blocks the way. `h` is its height in m. */
export interface Circle {
  x: number;
  z: number;
  r: number;
  h?: number;
}

/** The height in m of a structure without `h`. */
const ROOF = 14;
/** The height in m to which the jetpack rises after the start. */
const START_HEIGHT = 2.5;
/** The largest lean in rad with the jets, and with open wings. */
const LEAN = 0.6;
const PRONE = 1.25;
/** The acceleration in m/s² that gives a jet its full size. */
const FULL_JET = 16;
/** The height in m below which the jets throw dust. */
const DUST_HEIGHT = 6;

/** The search light goes down by this distance for each meter forward. */
const SEARCH_SLOPE = 0.6;

const UP = new Vector3(0, 1, 0);
let glow: ReturnType<typeof glowTexture> | null = null;

/** The ground for the flight: the terrain, the water of the Earth, and the roofs below `y`. */
export function flightWorld(body: BodyData, ground: (x: number, z: number) => number, circles: readonly Circle[], flatRadius: number, y: () => number): FlyWorld {
  const roof = (x: number, z: number) => circles.find((c) => Math.hypot(x - c.x, z - c.z) < c.r);
  const overSea = (x: number, z: number) => (body.id === 'earth' ? Math.max(0, x - coastline(z, flatRadius)) : 0);
  return {
    gravity: body.mu / (body.radius * body.radius),
    radius: body.radius,
    density: sampleAtmosphere(body, 0)?.density ?? 0,
    ground(x, z) {
      const floor = ground(x, z) + Math.min(9, overSea(x, z) * 0.035);
      const under = roof(x, z);
      if (!under) return floor;
      const height = under.h ?? ROOF;
      return height <= ROOF || y() > floor + height - 1 ? floor + height : floor;
    },
    landable: (x, z) => overSea(x, z) < 1 && !roof(x, z),
  };
}

/** The velocity in m/s that takes the captain from a roof or from the sea to a place where they can stand. */
export function wayOut({ x, z }: Place, world: FlyWorld, circles: readonly Circle[], flatRadius: number): Place | undefined {
  if (world.landable?.(x, z) ?? true) return undefined;
  const roof = circles.find((c) => Math.hypot(x - c.x, z - c.z) < c.r);
  if (!roof) return { x: -Math.min(20, 3 + (x - coastline(z, flatRadius)) * 0.3), z: 0 };
  const d = Math.hypot(x - roof.x, z - roof.z);
  return d > 0.01 ? { x: ((x - roof.x) / d) * 3, z: ((z - roof.z) / d) * 3 } : { x: 3, z: 0 };
}

/** The jetpack that the captain wears, and its flight. */
export class JetFlight {
  readonly jet = new Jetpack();
  active = false;
  /** True while it goes down to land. */
  landing = false;
  private starting = false;
  private model: JetpackModel | null = null;
  private world: FlyWorld | null = null;
  private lean = 0;
  private roll = 0;
  private air = 0;
  private time = 0;
  private dustDue = 0;
  private power = 0;

  /** Puts the jetpack on the back of the captain. */
  wear(actor: Actor, body: BodyData, ground: (x: number, z: number) => number, circles: readonly Circle[], flatRadius: number): void {
    this.takeOff();
    this.world = flightWorld(body, ground, circles, flatRadius, () => this.jet.y);
    this.air = airFactor(this.world.density);
    this.model = new JetpackModel(actor.person.dims, (glow ??= glowTexture()), hasWings(this.world));
    actor.person.wear(this.model.group);
  }

  /** Removes the jetpack from the captain. */
  takeOff(): void {
    this.model?.dispose();
    this.model = null;
    this.active = this.landing = false;
  }

  /** True when the density of the air lets the wings open. */
  get winged(): boolean {
    return this.model?.winged ?? false;
  }

  /** The output of the jets, from 0 to 1. */
  get output(): number {
    return this.active ? this.power : 0;
  }

  /** Hides the wings, which have no room on the seat of the quad. */
  setVisible(visible: boolean): void {
    if (this.model) this.model.group.visible = visible;
  }

  start(place: { x: number; y: number; z: number }, velocity: { x: number; y: number; z: number }, heading: number): void {
    this.jet.place(place.x, place.y, place.z, heading, velocity);
    this.active = this.starting = true;
    this.landing = false;
    this.lean = this.roll = 0;
  }

  /** Moves the captain. It returns true at the moment of the landing. */
  update(input: ControlInput, dt: number, circles: readonly Circle[], flatRadius: number, regolith: Regolith | null): boolean {
    const { jet, world } = this;
    if (!world) return false;
    if (input.jump) this.landing = false;
    const above = jet.y - world.ground(jet.x, jet.z);
    if (above > START_HEIGHT) this.starting = false;
    jet.update({
      forward: input.moveForward,
      turn: Math.max(-1, Math.min(1, input.moveX + input.lookX)),
      up: input.jump || this.starting,
      down: this.landing && !this.starting,
      drift: this.landing ? wayOut(jet, world, circles, flatRadius) : undefined,
    }, world, dt);

    const thrust = Math.hypot(jet.jets.x, jet.jets.y, jet.jets.z);
    const size = thrust < 0.02 ? 0 : Math.min(1, 0.15 + thrust / FULL_JET);
    this.power += (size - this.power) * Math.min(1, dt * 12);
    if (regolith && above < DUST_HEIGHT && this.power > 0.02) {
      const near = 1 - Math.max(0, above) / DUST_HEIGHT;
      this.dustDue += dt * 260 * near * this.power;
      const amount = Math.floor(this.dustDue / 6) * 6;
      this.dustDue -= amount;
      if (amount > 0) {
        const a = Math.random() * Math.PI * 2;
        const speed = 1.2 + 2.6 * near * this.power;
        regolith.spray(jet.x + Math.cos(a) * 0.4, jet.z + Math.sin(a) * 0.4, Math.cos(a) * speed, 0.7 * near, Math.sin(a) * speed, amount);
      }
    }
    if (!jet.grounded) return false;
    this.active = this.landing = false;
    return true;
  }

  /** Shows the jets and the wings, and turns the body of the captain. Call it each frame, also on foot. */
  show(actor: Actor, dt: number): void {
    const { model, jet, world } = this;
    if (!model || !world) return;
    this.time += dt;
    if (!this.active) {
      this.power *= Math.exp(-dt * 8);
      jet.wings = Math.max(0, jet.wings - dt * 1.5);
      model.update({ wings: jet.wings, jets: new Vector3(0, -this.power, 0), air: this.air, time: this.time });
      return;
    }
    const sin = Math.sin(jet.heading);
    const cos = Math.cos(jet.heading);
    const ahead = -sin * jet.jets.x - cos * jet.jets.z;
    const speed = -sin * jet.vx - cos * jet.vz;
    const upright = Math.max(-0.35, Math.min(LEAN, Math.atan2(ahead, Math.max(jet.jets.y, 2)) * 0.8 + Math.max(0, speed) * 0.006));
    const lean = upright + (PRONE - upright) * jet.lift;
    this.lean += (lean - this.lean) * Math.min(1, dt * 3.5);
    this.roll += (jet.bank - this.roll) * Math.min(1, dt * 5);

    const turn = new Quaternion().setFromAxisAngle(UP, jet.heading)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -this.roll))
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -this.lean));
    const { dims } = actor.person;
    const middle = new Vector3(0, dims.hipY + dims.spine, 0);
    actor.group.position.set(jet.x, jet.y, jet.z).add(middle).sub(middle.clone().applyQuaternion(turn));
    actor.group.quaternion.copy(turn);
    actor.animate({ motion: 'fly', phase: 0, time: this.time, lean: this.lean });

    const exhaust = new Vector3(jet.jets.x, jet.jets.y, jet.jets.z).negate();
    if (exhaust.lengthSq() < 1e-6) exhaust.set(0, -1, 0);
    exhaust.normalize().multiplyScalar(this.power).applyQuaternion(turn.invert());
    model.update({ wings: jet.wings, jets: exhaust, air: this.air, time: this.time });
  }

  /** The light of the jets, and the search light that shows the ground in front. `height` is the height in m above the ground. */
  lamps(height: number): Lamp[] {
    const { x, y, z, heading } = this.jet;
    const position = new Vector3(x, y + 0.6, z);
    const search = new Vector3(-Math.sin(heading), -SEARCH_SLOPE, -Math.cos(heading)).normalize();
    return [
      { position, direction: search, power: 3, reach: Math.max(16, height * 2.2) },
      { position, direction: new Vector3(0, -1, 0), power: this.power * 0.9, reach: 4 },
    ];
  }
}
