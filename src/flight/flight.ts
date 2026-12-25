import { Matrix4, Quaternion, Vector3 } from 'three';
import { isMoon } from '../core/moons';
import { BOOSTER_HEIGHT, directionFromLatLon, SITES, type Site } from '../core/sites';
import type { BodyData, BodyId, FrameTime, GameContext, LaunchEventId, TimeLimitReason } from '../core/types';
import { ascentOrientation, ascentPosition, planAscent, type AscentPlan } from './ascent';
import { sampleAtmosphere } from './atmosphere';
import { createBooster, RETURN_FUEL } from './booster';
import {
  BOOSTER_LANDING_OFFSET, DENSE_LANDING, EARTH_PARKING_ALTITUDE, FAST_TRAVEL_FRACTION, FAST_TRAVEL_RAMP, HELD_ORBIT_PERIOD, LAUNCH_TIMES, MANUAL_ACCELERATION, MOMENT_LEAD, ORBIT_ALTITUDE,
  SHIP_LANDING_OFFSET, SPEED_OF_LIGHT, SUN_ORBIT_RADII, THRUST_BUILD_UP, TIME_SCALES, TRANSFER_ACCELERATION, TURN_ACCELERATION, TURN_RATE,
} from './config';
import { descentPosition, planDescent, type Descent } from './descent';
import { updateEnvironment, type Warmth } from './environment';
import { clamp, hermite, lookOrientation, perpendicular, rotated, smoothstep } from './math';
import { arrivalFrame, pathLength, pathPosition, type Departure, type PathProgress, type TransferPath } from './path';
import { createTimeScaleSmoother } from './timescale';
import {
  bodyFixedFrame, bodyOrientation, bodyPosition, bodyVelocity, floorAltitude, orbitRate, referenceBodyAt, relativeGravity,
  sitePoint, spinVector,
} from './world';

/** Deceleration of the safety system in m/s². */
const SAFETY_ACCELERATION = 50;
/** The longest time in game seconds of the vertical braking of a safety stop, above a body without a solid surface. */
const SAFETY_STOP_TIME = 60;
/** The speed in m/s at which the nose is 45° from the vertical during a safety stop. */
const BRAKE_ATTITUDE_SPEED = 200;
/** The real seconds after a manual rotation, before the safety system turns the ship again. */
const RELEVEL_DELAY = 8;

/** The deceleration in m/s² with which the safety system stops a fall at `speed` m/s. */
function safetyDeceleration(body: BodyData, speed: number): number {
  return body.hasSolidSurface ? SAFETY_ACCELERATION : Math.max(SAFETY_ACCELERATION, speed / SAFETY_STOP_TIME);
}

/** An orbit around a body. `u` is the direction at angle 0, and `rate` is in rad/s around `normal`. */
interface Orbit {
  body: BodyId;
  u: Vector3;
  normal: Vector3;
  radius: number;
  rate: number;
  angle: number;
}

/** The rotation speed of the ship under the autopilot in rad per real second at the time scale 1. It increases with the time scale. */
const AUTOPILOT_TURN_RATE = 0.4;
const MAX_AUTOPILOT_TURN_RATE = 2;
/** Above this air density in kg/m³, the flaps turn the ship, and not the thrusters. */
const THRUSTER_DENSITY = 1e-3;

/** The turn in world axes from one orientation to another. The length is the angle in rad. */
function turnBetween(from: Quaternion, to: Quaternion): Vector3 {
  const { x, y, z, w } = to.clone().multiply(from.clone().invert());
  const turn = new Vector3(x, y, z).multiplyScalar(w < 0 ? -1 : 1);
  const sine = turn.length();
  return sine < 1e-9 ? turn.multiplyScalar(2) : turn.multiplyScalar((2 * Math.atan2(sine, Math.abs(w))) / sine);
}

/** The motion that controls the ship. Each variant keeps its state relative to a body. */
type Mode =
  /** On the pad or landed. `local` and `upright` are body-fixed. `burn` is the time since ignition, while the pad still holds the vehicle. */
  | { kind: 'ground'; body: BodyId; local: Vector3; upright: Quaternion; burn?: number }
  | { kind: 'ascent'; plan: AscentPlan; t: number }
  | ({ kind: 'orbit' } & Orbit)
  /** A smooth change from any motion near a body to a circular orbit. */
  | { kind: 'capture'; body: BodyId; u: Vector3; normal: Vector3; r0: number; climb: number; w0: number; w1: number; radius: number; t: number; duration: number }
  | { kind: 'transfer'; path: TransferPath; t: number; duration: number }
  /** Fast travel. `left` is the distance that remains. `brake` is set during the stop. */
  | { kind: 'fast'; path: TransferPath; s: number; ramp: number; speed: number; brake: { length: number; keep: number; x: number; speed: number } | null }
  /** Manual flight and coasting. */
  | { kind: 'free'; body: BodyId; position: Vector3; velocity: Vector3 }
  /**
   * The safety system holds the ship above a surface. The position and velocity are body-fixed.
   * `deceleration` is in m/s². `idle` is the real time since the last manual rotation.
   */
  | { kind: 'hold'; body: BodyId; position: Vector3; velocity: Vector3; deceleration: number; idle: number }
  /** The orbit changes so that it ends at the start point of the descent. */
  | ({ kind: 'prep'; turn: Quaternion; t: number; duration: number } & Orbit)
  | { kind: 'descent'; body: BodyId; descent: Descent; t: number };

/** The launch timeline. The return plan of the booster replaces the time of its landing at the separation. */
const launchEvents = ({ separation, orbit }: { separation: number; orbit: number }): readonly (readonly [LaunchEventId, number, boolean])[] => [
  ['countdown', -10, true], ['ignition', 0, true], ['separation', separation, true], ['booster-landing', separation + 290, false], ['orbit', orbit, false],
];

export function createFlight(ctx: GameContext) {
  const { state, bodies } = ctx;
  const booster = createBooster(ctx);
  const smooth = createTimeScaleSmoother();
  const warmth: Warmth = { sunny: 1, time: null };
  /** The manual rotation of the ship in rad per real second, in local axes. */
  const spin = new Vector3();
  /** The orientation that the autopilot wants, or `null` when it does not turn the ship. */
  let attitude: Quaternion | null = null;
  let lastAttitude: Quaternion | null = null;
  /** The part of `spin` with which the ship follows its path under the autopilot. */
  const following = new Vector3();
  let mode: Mode = { kind: 'ground', body: 'earth', local: new Vector3(), upright: new Quaternion() };
  let landAfterArrival = false;
  let pendingTransfer = false;
  let manualInput = false;
  /** The last key moment that returned the time scale to 1. */
  let shownMoment: object | null = null;

  /** The game time of the current ship position. In `update`, it is one step before `state.time` until `place` runs. */
  let placedAt = state.time;
  const rel = (body: BodyId) => ({
    position: state.ship.position.clone().sub(bodyPosition(ctx, body, placedAt)),
    velocity: state.ship.velocity.clone().sub(bodyVelocity(ctx, body, placedAt)),
  });
  const orbitRadius = (id: BodyId) =>
    id === 'sun' ? bodies[id].radius * SUN_ORBIT_RADII : bodies[id].radius + (ORBIT_ALTITUDE[id] ?? bodies[id].radius * 0.05);
  const circularRate = (id: BodyId, radius: number) => orbitRate(bodies[id], radius);

  function siteOf(body: BodyId): Site | undefined {
    return bodies[body].hasSolidSurface ? SITES[body] : undefined;
  }

  /** The body-fixed orientation of a ship that stands upright on a site. */
  function uprightAt(site: Site): Quaternion {
    const { east, up, south } = bodyFixedFrame(directionFromLatLon(site.latitude, site.longitude, new Vector3()));
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(east, up, south));
  }

  function resetLaunch(body: BodyId = 'earth') {
    state.launch.events = launchEvents(LAUNCH_TIMES[body] ?? LAUNCH_TIMES.earth!).map(([id, time, needsPlayer]) => ({ id, time, needsPlayer, done: false }));
    state.launch.clock = -10;
    state.launch.waitingFor = 'countdown';
  }

  const event = (id: LaunchEventId) => state.launch.events.find((e) => e.id === id);
  function complete(id: LaunchEventId) {
    const e = event(id);
    if (e) e.done = true;
    if (state.launch.waitingFor === id) state.launch.waitingFor = null;
  }

  /** Puts the ship on a booster on the launch mount of a site. */
  function goToPad(body: BodyId = 'earth') {
    const site = SITES[body]!;
    const height = site.mountHeight + BOOSTER_HEIGHT;
    mode = { kind: 'ground', body, local: sitePoint(site, bodies[body], [0, height, 0]), upright: uprightAt(site) };
    booster.attach(body);
    resetLaunch(body);
  }

  function goToOrbit(body: BodyId, u: Vector3, normal: Vector3, radius: number, angle = 0) {
    mode = { kind: 'orbit', body, u: u.clone(), normal: normal.clone(), radius, rate: circularRate(body, radius), angle };
  }

  function arrived() {
    if (mode.kind !== 'orbit') return;
    if (landAfterArrival && siteOf(mode.body)) return beginLanding();
    if (state.target && state.target !== mode.body && pendingTransfer) startTransfer(state.target);
  }

  function goFree(body: BodyId, circular: boolean) {
    const { position, velocity } = rel(body);
    const leavesHeldOrbit = mode.kind === 'orbit' && HELD_ORBIT_PERIOD[mode.body] !== undefined;
    if (circular || leavesHeldOrbit) {
      const radial = position.clone().normalize();
      velocity.crossVectors(new Vector3(0, 1, 0), radial).setLength(Math.sqrt(bodies[body].mu / position.length()));
    }
    mode = { kind: 'free', body, position, velocity };
  }

  function startCapture(body: BodyId) {
    const { position, velocity } = rel(body);
    const data = bodies[body];
    const r0 = position.length();
    const u = position.clone().divideScalar(r0);
    const momentum = new Vector3().crossVectors(position, velocity);
    const normal = momentum.lengthSq() > 1 ? momentum.clone().normalize() : perpendicular(u, new Vector3(0, 1, 0));
    const lowestOrbit = data.hasSolidSurface ? 100e3 : data.atmosphere!.top;
    const radius = body === 'sun' ? r0 : isMoon(body) ? orbitRadius(body) : clamp(r0, data.radius + lowestOrbit, data.radius + 2000e3);
    const w0 = momentum.length() / (r0 * r0);
    const w1 = circularRate(body, radius);
    const duration = clamp(Math.max(velocity.distanceTo(new Vector3().crossVectors(normal, u).multiplyScalar(w1 * radius)) / 15, Math.abs(radius - r0) / 500), 60, 900);
    const climb = clamp(velocity.dot(u), -Math.max(0, r0 - data.radius) / duration, radius / duration);
    mode = { kind: 'capture', body, u, normal, r0, climb, w0, w1, radius, t: 0, duration };
  }

  /** Starts the autopilot to the orbit around `to`, from the current motion. */
  function startTransfer(to: BodyId) {
    pendingTransfer = false;
    if (mode.kind === 'orbit' && mode.body === to) return arrived();
    let from: Departure;
    if (mode.kind === 'orbit') {
      const u = rotated(mode.u, mode.normal, mode.angle);
      from = { kind: 'orbit', body: mode.body, u, normal: mode.normal.clone(), radius: mode.radius, rate: mode.rate };
    } else {
      const body = state.ship.referenceBody;
      const { position, velocity } = rel(body);
      if (position.length() < bodies[body].radius * 4) {
        pendingTransfer = body !== to;
        return startCapture(body);
      }
      from = { kind: 'free', body, position, velocity };
    }
    const path: TransferPath = { from, to, radius: orbitRadius(to) };
    const length = pathLength(ctx, path, progress(0, 1e4));
    const duration = Math.max(2400, 2 * Math.sqrt(length / TRANSFER_ACCELERATION));
    mode = { kind: 'transfer', path, t: 0, duration };
  }

  /** The progress of a transfer with constant acceleration to the middle and constant deceleration after it. */
  function progress(t: number, duration: number): PathProgress {
    const x = clamp(t / duration, 0, 1);
    const s = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
    return { s, elapsed: t, left: Math.max(0, duration - t), settle: Math.min(600, duration / 20), nearTurn: false };
  }

  const fastProgress = (s: number): PathProgress => ({ s, elapsed: 1, left: 0, settle: 1e-6, nearTurn: true });

  const systemOf = (id: BodyId): BodyId => {
    const parent = bodies[id].parent;
    return !parent || parent === 'sun' ? id : systemOf(parent);
  };

  function canFastTravel(): boolean {
    return state.phase === 'space' && state.target !== null && systemOf(state.target) !== systemOf(state.ship.referenceBody);
  }

  function toggleFastTravel() {
    if (mode.kind === 'fast') return stopFastTravel();
    if (!canFastTravel()) return;
    const body = state.ship.referenceBody;
    const from: Departure = mode.kind === 'orbit'
      ? { kind: 'orbit', body: mode.body, u: rotated(mode.u, mode.normal, mode.angle), normal: mode.normal.clone(), radius: mode.radius, rate: mode.rate }
      : { kind: 'free', body, position: rel(body).position, velocity: new Vector3() };
    pendingTransfer = false;
    mode = { kind: 'fast', path: { from, to: state.target!, radius: orbitRadius(state.target!) }, s: 0, ramp: 0, speed: 0, brake: null };
  }

  function stopFastTravel() {
    if (mode.kind !== 'fast' || mode.brake) return;
    const left = pathLength(ctx, mode.path, fastProgress(mode.s)) * (1 - mode.s);
    const length = Math.min(left, (mode.speed * state.timeScale * FAST_TRAVEL_RAMP) / 2);
    mode.brake = { length, keep: left - length, x: 0, speed: mode.speed };
  }

  function beginLanding() {
    if (mode.kind !== 'orbit') return;
    const orbit = mode;
    const site = siteOf(orbit.body);
    if (!site) return;
    landAfterArrival = false;
    const data = bodies[orbit.body];
    const atmosphere = data.atmosphere !== null;
    const downrange = atmosphere ? 0.6 : 0.35;
    const landing = sitePoint(site, data, SHIP_LANDING_OFFSET[orbit.body] ?? [0, 0, 0]);
    const { up: target, east } = bodyFixedFrame(landing);
    const axis = new Vector3().crossVectors(target, east);
    const start = rotated(target, axis, -downrange);
    const heading = rotated(east, axis, -downrange);

    const basis = (u: Vector3, forward: Vector3) =>
      new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(u, forward, new Vector3().crossVectors(u, forward)));
    const period = (2 * Math.PI) / orbit.rate;
    let best = { turn: new Quaternion(), duration: period, angle: Infinity };
    for (let i = 16; i <= 80; i++) {
      const duration = (period * i) / 64;
      const u = rotated(orbit.u, orbit.normal, orbit.angle + orbit.rate * duration);
      const attitude = bodyOrientation(ctx, orbit.body, state.time + duration);
      const wanted = basis(start.clone().applyQuaternion(attitude), heading.clone().applyQuaternion(attitude));
      const turn = wanted.multiply(basis(u, new Vector3().crossVectors(orbit.normal, u)).invert());
      const angle = turn.angleTo(new Quaternion());
      if (angle < best.angle) best = { turn, duration, angle };
    }
    mode = { ...orbit, kind: 'prep', turn: best.turn, t: 0, duration: best.duration };
    state.phase = 'landing';
  }

  function beginDescent(body: BodyId, position: Vector3, velocity: Vector3) {
    const data = bodies[body];
    const atmosphere = data.atmosphere !== null;
    const toFixed = bodyOrientation(ctx, body).invert();
    const surface = velocity.clone().sub(new Vector3().crossVectors(spinVector(ctx, body), position));
    const landing = sitePoint(siteOf(body)!, data, SHIP_LANDING_OFFSET[body] ?? [0, 0, 0]);
    const dense = DENSE_LANDING[body];
    const speedAt = dense && ((height: number) =>
      Math.min(dense.speed, Math.sqrt((2 * dense.dynamicPressure) / (sampleAtmosphere(data, height)?.density ?? 0))));
    const descent = planDescent(
      position.clone().applyQuaternion(toFixed), surface.applyQuaternion(toFixed), landing,
      (angle, rate) => (2 * angle) / rate, dense?.height ?? (atmosphere ? 1200 : 600),
      speedAt ? speedAt(dense.height) : atmosphere ? 80 : 40, speedAt,
    );
    mode = { kind: 'descent', body, descent, t: 0 };
  }

  function touchDown(body: BodyId, local: Vector3) {
    mode = { kind: 'ground', body, local, upright: uprightAt(siteOf(body)!) };
    state.phase = 'landed';
    state.timeScaleTarget = 1;
    state.ship.landedOn = body;
    state.ship.crashIndicator = false;
  }

  function takeOff() {
    if (state.phase !== 'landed' || mode.kind !== 'ground') return;
    const site = siteOf(mode.body);
    if (!site) return;
    landAfterArrival = false;
    state.target = null;
    if (site.usesBooster) {
      goToPad(mode.body);
      state.phase = 'launchpad';
    } else {
      place();
      const origin = rel(mode.body).position;
      const plan = planAscent(ctx, mode.body, origin, state.ship.orientation, orbitRadius(mode.body) - bodies[mode.body].radius);
      mode = { kind: 'ascent', plan, t: 0 };
      state.launch.events = [];
      state.launch.clock = 0;
      state.launch.waitingFor = null;
      state.phase = 'ascent';
      pendingTransfer = true;
    }
    state.ship.landedOn = null;
  }

  function action(id: LaunchEventId | null) {
    if (id === null || state.launch.waitingFor !== id) return;
    if (id === 'countdown') {
      if (state.phase === 'launchpad') complete(id);
    } else if (id === 'ignition' && mode.kind === 'ground') {
      complete(id);
      mode.burn = 0;
      state.phase = 'ascent';
      state.ship.landedOn = null;
      pendingTransfer = true;
    } else if (id === 'separation') {
      complete(id);
      const duration = booster.separate();
      const landing = event('booster-landing');
      if (landing) landing.time = state.launch.clock + duration;
    }
  }

  function setTarget(body: BodyId | null) {
    const changed = body !== state.target;
    state.target = body;
    if (state.phase !== 'space' && state.phase !== 'landing') return;
    landAfterArrival = false;
    if (body === null) {
      if (mode.kind === 'fast') stopFastTravel();
      else if (mode.kind === 'transfer' || mode.kind === 'capture' || mode.kind === 'prep' || mode.kind === 'descent') goFree(state.ship.referenceBody, true);
      pendingTransfer = false;
      state.phase = 'space';
      return;
    }
    if (mode.kind === 'fast') {
      if (changed) stopFastTravel();
      pendingTransfer = changed;
      return;
    }
    if (mode.kind === 'transfer' && !changed) return;
    state.phase = 'space';
    if (mode.kind === 'prep') goToOrbit(mode.body, prepDirection(mode), prepNormal(mode), mode.radius);
    else if (mode.kind === 'transfer' || mode.kind === 'descent' || mode.kind === 'capture') goFree(state.ship.referenceBody, false);
    startTransfer(body);
  }

  function land() {
    if (state.phase !== 'space') return;
    const body = state.target && siteOf(state.target) ? state.target : state.ship.referenceBody;
    if (!siteOf(body)) return;
    if (mode.kind === 'fast') {
      landAfterArrival = mode.path.to === body;
      return;
    }
    landAfterArrival = true;
    if (mode.kind === 'orbit' && mode.body === body) return beginLanding();
    if (mode.kind === 'transfer' && mode.path.to === body) return;
    if (mode.kind === 'capture' && mode.body === body) return;
    if (mode.kind === 'transfer' || mode.kind === 'capture') goFree(state.ship.referenceBody, false);
    startTransfer(body);
  }

  type Prep = Extract<Mode, { kind: 'prep' }>;
  const prepTurn = (m: Prep) => new Quaternion().slerp(m.turn, smoothstep(m.t / m.duration));
  const prepDirection = (m: Prep) => rotated(m.u, m.normal, m.angle + m.rate * m.t).applyQuaternion(prepTurn(m));
  const prepNormal = (m: Prep) => m.normal.clone().applyQuaternion(prepTurn(m));

  /** The velocity of a path at offset 0. The samples stay between the offsets `first` and `last`. */
  function velocityAlong(at: (offset: number) => Vector3, first: number, last: number): Vector3 {
    const lo = clamp(first, -0.5, 0);
    const hi = clamp(last, 0, 0.5);
    return at(hi).sub(at(lo)).divideScalar(Math.max(hi - lo, 1e-3));
  }

  /** Writes the position, velocity, and orientation of the ship for the current mode. It does not advance time. */
  function place(): void {
    const { ship, time } = state;
    let desired: Quaternion | null = null;
    placedAt = time;
    switch (mode.kind) {
      case 'ground': {
        const attitude = bodyOrientation(ctx, mode.body);
        const local = mode.local.clone().applyQuaternion(attitude);
        ship.position.copy(bodyPosition(ctx, mode.body)).add(local);
        ship.velocity.copy(bodyVelocity(ctx, mode.body)).add(new Vector3().crossVectors(spinVector(ctx, mode.body), local));
        ship.orientation.copy(attitude.multiply(mode.upright));
        ship.throttle = 0;
        ship.autopilot = mode.burn === undefined ? 'coast' : 'ascent';
        if (mode.burn !== undefined) state.booster.throttle = smoothstep(mode.burn / THRUST_BUILD_UP);
        break;
      }
      case 'ascent': {
        const { plan, t } = mode;
        const at = (offset: number) => {
          const base = ascentPosition(ctx, plan, Math.max(0, t + offset));
          const attitude = ascentOrientation(plan, base, Math.max(0, t + offset));
          if (SITES[plan.body]?.usesBooster) base.addScaledVector(new Vector3(0, 1, 0).applyQuaternion(attitude), BOOSTER_HEIGHT);
          return { position: base.add(bodyPosition(ctx, plan.body, time + offset)), attitude };
        };
        const now = at(0);
        ship.position.copy(now.position);
        ship.velocity.copy(velocityAlong((offset) => at(offset).position, -t, 0.5));
        ship.orientation.copy(now.attitude);
        const inOrbit = t >= plan.duration;
        const dense = plan.body === 'earth' && t > 45 && t < 75;
        const stacked = state.booster.attached && SITES[plan.body]?.usesBooster;
        ship.throttle = inOrbit || stacked ? 0 : 1;
        if (stacked) {
          state.booster.throttle = inOrbit ? 0 : t > LAUNCH_TIMES[plan.body]!.separation ? 0.2 : dense ? 0.7 : 1;
        }
        ship.autopilot = inOrbit ? 'orbit' : 'ascent';
        break;
      }
      case 'orbit':
      case 'prep': {
        const u = mode.kind === 'orbit' ? rotated(mode.u, mode.normal, mode.angle) : prepDirection(mode);
        const normal = mode.kind === 'orbit' ? mode.normal : prepNormal(mode);
        const forward = new Vector3().crossVectors(normal, u);
        ship.position.copy(bodyPosition(ctx, mode.body)).addScaledVector(u, mode.radius);
        ship.velocity.copy(bodyVelocity(ctx, mode.body)).addScaledVector(forward, mode.radius * mode.rate);
        if (mode.kind === 'prep') {
          const m = mode;
          const at = (offset: number) => prepDirection({ ...m, t: m.t + offset }).multiplyScalar(m.radius);
          ship.velocity.copy(bodyVelocity(ctx, m.body)).add(velocityAlong(at, -0.5, 0.5));
        }
        desired = lookOrientation(forward, u.clone().negate());
        ship.throttle = 0;
        ship.autopilot = mode.kind === 'orbit' ? 'orbit' : 'landing';
        break;
      }
      case 'capture': {
        const m = mode;
        const lowest = Math.min(m.r0, bodies[m.body].radius + floorAltitude(bodies[m.body]));
        const at = (offset: number) => {
          const t = m.t + offset;
          const angle = m.w0 * t + (m.w1 - m.w0) * (t ** 3 / m.duration ** 2 - t ** 4 / (2 * m.duration ** 3));
          const radius = Math.max(hermite(t / m.duration, m.r0, m.climb * m.duration, m.radius, 0), lowest);
          return rotated(m.u, m.normal, angle).multiplyScalar(radius);
        };
        ship.position.copy(at(0)).add(bodyPosition(ctx, m.body));
        ship.velocity.copy(velocityAlong(at, -m.t, m.duration - m.t)).add(bodyVelocity(ctx, m.body));
        const up = ship.position.clone().sub(bodyPosition(ctx, m.body)).normalize();
        desired = lookOrientation(new Vector3().crossVectors(m.normal, up), up.clone().negate());
        ship.throttle = 0.4;
        ship.autopilot = 'transfer';
        break;
      }
      case 'transfer': {
        const { path, t, duration } = mode;
        const at = (offset: number) => pathPosition(ctx, path, progress(t + offset, duration), time + offset);
        ship.position.copy(at(0));
        ship.velocity.copy(velocityAlong(at, -t, duration - t));
        const x = t / duration;
        const anchor = x < 0.5 ? path.from.body : path.to;
        const thrust = ship.velocity.clone().sub(bodyVelocity(ctx, anchor)).multiplyScalar(x < 0.5 ? 1 : -1);
        if (thrust.lengthSq() > 1) desired = lookOrientation(thrust, new Vector3(0, -1, 0));
        ship.throttle = Math.abs(x - 0.5) < 0.02 ? 0 : 1;
        ship.autopilot = 'transfer';
        break;
      }
      case 'fast': {
        const { path, s } = mode;
        ship.position.copy(pathPosition(ctx, path, fastProgress(s)));
        const direction = bodyPosition(ctx, path.to).sub(ship.position).normalize();
        ship.velocity.copy(bodyVelocity(ctx, path.to)).addScaledVector(direction, mode.speed);
        desired = lookOrientation(direction, new Vector3(0, -1, 0));
        ship.throttle = mode.speed > 0 ? 1 : 0;
        ship.autopilot = 'transfer';
        break;
      }
      case 'free': {
        ship.position.copy(bodyPosition(ctx, mode.body)).add(mode.position);
        ship.velocity.copy(bodyVelocity(ctx, mode.body)).add(mode.velocity);
        ship.throttle = manualInput ? ctx.input.thrust : 0;
        ship.autopilot = manualInput ? 'manual' : 'coast';
        break;
      }
      case 'hold': {
        const attitude = bodyOrientation(ctx, mode.body);
        const local = mode.position.clone().applyQuaternion(attitude);
        ship.position.copy(bodyPosition(ctx, mode.body)).add(local);
        ship.velocity.copy(mode.velocity).applyQuaternion(attitude).add(bodyVelocity(ctx, mode.body))
          .add(new Vector3().crossVectors(spinVector(ctx, mode.body), local));
        ship.throttle = mode.velocity.length() > 50 ? 1 : 0.3;
        ship.autopilot = 'hold';
        break;
      }
      case 'descent': {
        const { body, descent, t } = mode;
        const at = (offset: number) =>
          descentPosition(descent, t + offset).applyQuaternion(bodyOrientation(ctx, body, time + offset)).add(bodyPosition(ctx, body, time + offset));
        ship.position.copy(at(0));
        ship.velocity.copy(velocityAlong(at, -t, descent.duration - t));
        const attitude = bodyOrientation(ctx, body);
        const relative = ship.position.clone().sub(bodyPosition(ctx, body));
        const surface = ship.velocity.clone().sub(bodyVelocity(ctx, body))
          .sub(new Vector3().crossVectors(spinVector(ctx, body), relative));
        const up = relative.normalize();
        const atmosphere = bodies[body].atmosphere !== null;
        desired = attitude.multiply(uprightAt(siteOf(body)!));
        if (t < descent.mainTime - 40 && surface.lengthSq() > 1) {
          const forward = surface.clone().normalize();
          desired = atmosphere
            ? lookOrientation(perpendicular(forward, up), forward)
            : lookOrientation(forward.clone().negate(), up.clone().negate());
        }
        ship.throttle = t >= descent.mainTime ? 0.6 : !atmosphere || t < 60 ? 0.5 : 0;
        ship.autopilot = 'landing';
        break;
      }
    }
    attitude = desired;
  }

  /** The acceleration of manual thrust. It is larger than the gravity of a giant planet, so that the ship can climb out. */
  function manualAcceleration(id: BodyId): number {
    const { kind, hasSolidSurface, mu, radius } = bodies[id];
    return kind === 'planet' && !hasSolidSurface ? Math.max(MANUAL_ACCELERATION, (1.2 * mu) / radius ** 2) : MANUAL_ACCELERATION;
  }

  function advanceFree(dt: number) {
    if (mode.kind !== 'free') return;
    const thrust = manualInput
      ? new Vector3(0, ctx.input.thrust * manualAcceleration(mode.body), 0).applyQuaternion(state.ship.orientation)
      : new Vector3();
    let { body } = mode;
    const { position, velocity } = mode;
    let time = state.time - dt;
    let left = dt;
    while (left > 1e-9) {
      const data = bodies[body];
      const radius = position.length();
      const gap = radius - data.radius - floorAltitude(data);
      const climb = velocity.dot(position) / radius;
      if ((gap <= 1 && climb <= 0) || (climb < 0 && climb * climb > 2 * safetyDeceleration(data, -climb) * gap)) {
        mode = { kind: 'free', body, position, velocity };
        startHold(left);
        return;
      }
      const natural = clamp(Math.sqrt(radius ** 3 / data.mu) / 300, 0.05, 20);
      const near = Math.max(0.05, (0.25 * Math.max(gap, 1000)) / Math.max(velocity.length(), 1));
      const h = Math.min(left, natural, near);
      velocity.addScaledVector(relativeGravity(ctx, body, position, time).add(thrust), h / 2);
      position.addScaledVector(velocity, h);
      time += h;
      left -= h;
      velocity.addScaledVector(relativeGravity(ctx, body, position, time).add(thrust), h / 2);
      const world = bodyPosition(ctx, body, time).add(position);
      const next = referenceBodyAt(ctx, world);
      if (next !== body) {
        position.copy(world).sub(bodyPosition(ctx, next, time));
        velocity.add(bodyVelocity(ctx, body, time)).sub(bodyVelocity(ctx, next, time));
        body = next;
      }
    }
    mode = { kind: 'free', body, position, velocity };
  }

  function startHold(dt: number) {
    if (mode.kind !== 'free') return;
    const time = state.time - dt;
    const toFixed = bodyOrientation(ctx, mode.body, time).invert();
    const surface = mode.velocity.clone().sub(new Vector3().crossVectors(spinVector(ctx, mode.body, time), mode.position));
    const data = bodies[mode.body];
    const radius = mode.position.length();
    const fall = Math.max(0, -mode.velocity.dot(mode.position) / radius);
    const gap = Math.max(1, radius - data.radius - floorAltitude(data));
    const deceleration = data.hasSolidSurface
      ? SAFETY_ACCELERATION
      : Math.max(safetyDeceleration(data, fall), fall ** 2 / (2 * gap));
    mode = {
      kind: 'hold', body: mode.body, position: mode.position.clone().applyQuaternion(toFixed), velocity: surface.applyQuaternion(toFixed),
      deceleration, idle: RELEVEL_DELAY,
    };
    state.ship.crashIndicator = true;
    advanceHold(dt);
  }

  function advanceHold(dt: number) {
    if (mode.kind !== 'hold') return;
    const { position, velocity, deceleration } = mode;
    const floor = bodies[mode.body].radius + floorAltitude(bodies[mode.body]);
    for (let left = dt; left > 1e-9; ) {
      const h = Math.min(left, 0.5);
      left -= h;
      const up = position.clone().normalize();
      const climb = velocity.dot(up);
      const limited = Math.max(climb, -Math.sqrt(2 * deceleration * Math.max(0, position.length() - floor)));
      velocity.addScaledVector(up, -climb).multiplyScalar(Math.exp(-h / 2)).addScaledVector(up, Math.min(limited, 0));
      position.addScaledVector(velocity, h);
      if (position.length() < floor) {
        position.setLength(floor);
        velocity.set(0, 0, 0);
      }
    }
  }

  function liftOff() {
    if (mode.kind !== 'ground') return;
    const { body } = mode;
    place();
    booster.follow();
    const origin = state.booster.position.clone().sub(bodyPosition(ctx, body));
    mode = { kind: 'ascent', plan: planAscent(ctx, body, origin, state.booster.orientation, SITES[body]!.orbitAltitude), t: 0 };
  }

  function advance(dt: FrameTime) {
    switch (mode.kind) {
      case 'ground':
        if (mode.burn === undefined) return;
        mode.burn += dt.game;
        if (mode.burn >= THRUST_BUILD_UP) liftOff();
        return;
      case 'ascent': {
        mode.t += dt.game;
        const { plan, t } = mode;
        if (t < plan.duration || (SITES[plan.body]?.usesBooster && state.booster.attached)) return;
        place();
        const { position, velocity } = rel(plan.body);
        const normal = new Vector3().crossVectors(position, velocity).normalize();
        goToOrbit(plan.body, position.clone().normalize(), normal, position.length());
        complete('orbit');
        state.phase = 'space';
        if (landAfterArrival || pendingTransfer) arrived();
        pendingTransfer = false;
        return;
      }
      case 'orbit':
        mode.angle += mode.rate * dt.game;
        return;
      case 'capture': {
        mode.t += dt.game;
        if (mode.t < mode.duration) return;
        const { body, u, normal, radius, w0, w1, duration, t } = mode;
        goToOrbit(body, rotated(u, normal, w0 * duration + ((w1 - w0) * duration) / 2), normal, radius, w1 * (t - duration));
        return arrived();
      }
      case 'transfer': {
        mode.t += dt.game;
        if (mode.t < mode.duration) return;
        const { path, t, duration } = mode;
        const { u, normal, rate } = arrivalFrame(ctx, path, progress(duration, duration));
        goToOrbit(path.to, u, normal, path.radius, rate * (t - duration));
        return arrived();
      }
      case 'fast':
        return advanceFast(dt);
      case 'free':
        return advanceFree(dt.game);
      case 'hold':
        if (manualInput && ctx.input.thrust > 0.05) {
          goFree(mode.body, false);
          return advanceFree(dt.game);
        }
        state.ship.orientation.premultiply(
          bodyOrientation(ctx, mode.body).multiply(bodyOrientation(ctx, mode.body, state.time - dt.game).invert()),
        );
        return advanceHold(dt.game);
      case 'prep': {
        mode.t += dt.game;
        if (mode.t < mode.duration) return;
        mode.t = mode.duration;
        const u = prepDirection(mode);
        const velocity = new Vector3().crossVectors(prepNormal(mode), u).multiplyScalar(mode.radius * mode.rate);
        return beginDescent(mode.body, u.multiplyScalar(mode.radius), velocity);
      }
      case 'descent': {
        mode.t += dt.game;
        const { body, descent } = mode;
        if (mode.t >= descent.duration) touchDown(body, descentPosition(descent, descent.duration));
        return;
      }
    }
  }

  function advanceFast(dt: FrameTime) {
    if (mode.kind !== 'fast') return;
    const { path, brake } = mode;
    const length = pathLength(ctx, path, fastProgress(mode.s));
    let left = length * (1 - mode.s);
    if (brake) {
      brake.x = Math.min(1, brake.x + dt.real / FAST_TRAVEL_RAMP);
      const x = brake.x;
      left = brake.keep + brake.length * (1 - (2 * x - 2 * x ** 3 + x ** 4));
      mode.speed = brake.speed * (1 - smoothstep(x));
    } else {
      mode.ramp += dt.real / FAST_TRAVEL_RAMP;
      mode.speed = smoothstep(mode.ramp) * FAST_TRAVEL_FRACTION * SPEED_OF_LIGHT;
      const stop = (mode.speed * state.timeScale * FAST_TRAVEL_RAMP) / 2;
      const next = left - mode.speed * dt.game;
      if (next <= stop) {
        left = Math.min(left, stop);
        mode.brake = { length: left, keep: 0, x: 0, speed: mode.speed };
      } else {
        left = next;
      }
    }
    mode.s = clamp(1 - left / length, 0, 1);
    if (!brake || brake.x < 1) return;
    if (brake.keep <= 0) {
      const { u, normal } = arrivalFrame(ctx, path, fastProgress(1));
      goToOrbit(path.to, u, normal, path.radius);
      pendingTransfer = false;
      return arrived();
    }
    mode.speed = 0;
    place();
    goFree(referenceBodyAt(ctx, state.ship.position), true);
    if ((pendingTransfer || landAfterArrival) && state.target) startTransfer(state.target);
  }

  function handleInput(dt: FrameTime) {
    const { pitch, yaw, roll, thrust } = ctx.input;
    manualInput = state.phase === 'space' && Math.max(Math.abs(pitch), Math.abs(yaw), Math.abs(roll), thrust) > 0.05;
    if (manualInput) {
      landAfterArrival = false;
      pendingTransfer = false;
      if (mode.kind === 'fast') stopFastTravel();
      else if (mode.kind !== 'free' && mode.kind !== 'hold') goFree(state.ship.referenceBody, false);
    }
    const manual = state.phase === 'space' && (mode.kind === 'free' || mode.kind === 'hold');
    if (manual) {
      spin.sub(following);
      following.set(0, 0, 0);
      let wanted = new Vector3(-pitch, roll, yaw).multiplyScalar(TURN_RATE);
      if (mode.kind === 'hold') {
        mode.idle = Math.max(Math.abs(pitch), Math.abs(yaw), Math.abs(roll)) > 0.05 ? 0 : mode.idle + dt.real;
        if (!manualInput && mode.idle >= RELEVEL_DELAY) wanted = holdRotation(mode);
      }
      turnShip(wanted, dt.real);
    } else state.ship.thrusters.set(0, 0, 0);
  }

  /**
   * The rotation speed in rad/s, in local axes, that turns the engines against the motion of a safety stop.
   * At low speed the nose points up.
   */
  function holdRotation({ body, position, velocity }: Extract<Mode, { kind: 'hold' }>): Vector3 {
    const nose = new Vector3(0, 1, 0);
    const target = position.clone().setLength(BRAKE_ATTITUDE_SPEED).sub(velocity).normalize()
      .applyQuaternion(bodyOrientation(ctx, body))
      .applyQuaternion(state.ship.orientation.clone().invert());
    const angle = nose.angleTo(target);
    const axis = nose.cross(target);
    if (axis.lengthSq() < 1e-12) axis.set(1, 0, 0);
    return axis.setLength(Math.min(TURN_RATE, Math.sqrt(TURN_ACCELERATION * angle), 2 * angle));
  }

  /** Turns the ship with its thrusters, until its rotation speed is `wanted` rad/s in local axes. */
  function turnShip(wanted: Vector3, dt: number, acceleration = TURN_ACCELERATION) {
    const { orientation, thrusters } = state.ship;
    const limit = acceleration * dt;
    if (limit <= 0) return;
    const change = wanted.sub(spin).clampLength(0, limit);
    thrusters.copy(change).divideScalar(limit);
    spin.add(change);
    const rate = spin.length();
    if (rate > 1e-6) orientation.multiply(new Quaternion().setFromAxisAngle(spin.clone().divideScalar(rate), rate * dt)).normalize();
  }

  /** Turns the ship to the orientation that the autopilot wants. The ship starts and stops the turn with its thrusters. */
  function steer(dt: number) {
    const { ship, environment } = state;
    const before = lastAttitude;
    lastAttitude = attitude?.clone() ?? null;
    if (!attitude) {
      if (mode.kind === 'free' || mode.kind === 'hold') return;
      spin.set(0, 0, 0);
      following.set(0, 0, 0);
      return;
    }
    if (dt <= 0) return;
    const rate = Math.min(AUTOPILOT_TURN_RATE * Math.sqrt(Math.max(1, state.timeScale)), MAX_AUTOPILOT_TURN_RATE);
    const follow = before ? turnBetween(before, attitude).divideScalar(dt) : new Vector3();
    if (follow.length() > MAX_AUTOPILOT_TURN_RATE) follow.set(0, 0, 0);
    const behind = turnBetween(ship.orientation, attitude).addScaledVector(follow, -dt);
    const angle = behind.length();
    const wanted = behind.setLength(Math.min(rate, Math.sqrt(rate * angle), 4 * angle, angle / dt)).add(follow);
    const toShip = ship.orientation.clone().invert();
    following.copy(follow).applyQuaternion(toShip);
    turnShip(wanted.applyQuaternion(toShip), dt, rate);
    if (environment.density > THRUSTER_DENSITY) ship.thrusters.set(0, 0, 0);
  }

  function advanceLaunch(dt: number) {
    const { launch } = state;
    if (!event('countdown')?.done) return;
    const booster = event('booster-landing')!;
    if (state.booster.landed) booster.done = true;
    if (launch.waitingFor || (event('orbit')!.done && booster.done)) return;
    launch.clock += dt;
    for (const id of ['ignition', 'separation'] as const) {
      const e = event(id)!;
      if (e.done || launch.clock < e.time) continue;
      launch.clock = e.time;
      launch.waitingFor = id;
      return;
    }
  }

  /** The highest time scale at which the player can still follow the current motion, and the reason for it. */
  function timeLimit(): { limit: number; reason: TimeLimitReason | null } {
    if (state.phase === 'crew' || state.phase === 'boarding' || state.phase === 'launchpad') return { limit: 1, reason: 'launch' };
    let limit = Infinity;
    let reason: TimeLimitReason | null = null;
    const hold = (value: number, why: TimeLimitReason) => {
      if (value < limit) [limit, reason] = [value, why];
    };
    /** One orbit uses at least 10 real seconds. */
    const holdOrbit = (body: BodyId, radius: number) => hold((2 * Math.PI) / circularRate(body, radius) / 10, 'orbit');
    switch (mode.kind) {
      case 'ground':
        if (mode.burn !== undefined) hold(10, 'launch');
        break;
      case 'ascent': {
        hold(100, 'launch');
        const separation = event('separation');
        if (separation && !separation.done) hold(clamp((separation.time - state.launch.clock) / 1.5, 10, 100), 'separation');
        break;
      }
      case 'orbit':
      case 'capture':
        holdOrbit(mode.body, mode.radius);
        break;
      case 'transfer':
        hold(Math.max(100, Math.min(mode.t, mode.duration - mode.t) / 0.8), mode.t < mode.duration / 2 ? 'orbit' : 'arrival');
        break;
      case 'free':
      case 'hold': {
        const radius = state.environment.altitude + bodies[mode.body].radius;
        const gap = Math.max(0, state.environment.altitude - floorAltitude(bodies[mode.body]));
        const climb = mode.kind === 'free' ? mode.velocity.dot(mode.position) / mode.position.length() : 0;
        holdOrbit(mode.body, radius);
        if (climb < -1) hold(gap / -climb / 3, 'surface');
        if (manualInput) hold(30, 'manual');
        break;
      }
      case 'prep':
        hold((mode.duration - mode.t) / 1.5 + 100, 'landing');
        break;
      case 'descent':
        hold(Math.min(100, (mode.descent.duration - mode.t) / 4), 'landing');
        break;
    }
    if (booster.flying) hold(100, 'booster');
    return { limit: Math.max(1, limit), reason };
  }

  /** The next key moment, with the game seconds until it, or `null`. A key moment is a stage separation or the start of an orbit. */
  function nextMoment(): { moment: object; remaining: number; reason: TimeLimitReason } | null {
    switch (mode.kind) {
      case 'ascent': {
        const separation = event('separation');
        if (separation && !separation.done) return { moment: separation, remaining: separation.time - state.launch.clock, reason: 'separation' };
        return { moment: mode, remaining: mode.plan.duration - mode.t, reason: 'orbit' };
      }
      case 'capture':
      case 'transfer':
        return { moment: mode, remaining: mode.duration - mode.t, reason: 'arrival' };
      case 'fast': {
        const stops = mode.brake && mode.brake.keep <= 0 && (1 - mode.brake.x) * FAST_TRAVEL_RAMP < MOMENT_LEAD / 2;
        return stops ? { moment: mode, remaining: 0, reason: 'arrival' } : null;
      }
      default:
        return null;
    }
  }

  /**
   * The highest time scale before the next key moment. It decreases to 1, and then the selected time scale also becomes 1.
   * This occurs one time for each moment, so the player can increase the time scale again.
   */
  function momentLimit(): { limit: number; reason: TimeLimitReason } | null {
    const next = nextMoment();
    if (!next || next.moment === shownMoment) return null;
    const limit = next.remaining - MOMENT_LEAD;
    if (limit > 1) return { limit, reason: next.reason };
    shownMoment = next.moment;
    state.timeScaleTarget = 1;
    return null;
  }

  function arrivalTime(): number | null {
    switch (mode.kind) {
      case 'transfer':
        return mode.duration - mode.t;
      case 'prep':
        return mode.duration - mode.t;
      case 'descent':
        return mode.descent.duration - mode.t;
      case 'fast': {
        if (mode.brake) return mode.brake.keep > 0 ? null : (1 - mode.brake.x) * FAST_TRAVEL_RAMP * state.timeScale;
        return mode.speed > 0 ? (pathLength(ctx, mode.path, fastProgress(mode.s)) * (1 - mode.s)) / mode.speed : null;
      }
      default:
        return null;
    }
  }

  function refresh() {
    const { ship } = state;
    place();
    ship.referenceBody = mode.kind === 'orbit' || mode.kind === 'prep' || mode.kind === 'descent' || mode.kind === 'ground'
      ? mode.body
      : referenceBodyAt(ctx, ship.position);
    ship.fastTravel = mode.kind === 'fast' ? mode.speed / (FAST_TRAVEL_FRACTION * SPEED_OF_LIGHT) : 0;
    if (state.booster.attached) {
      booster.follow();
      const burnt = mode.kind === 'ascent' ? Math.min(1, mode.t / (LAUNCH_TIMES[mode.plan.body]?.separation ?? 1)) : mode.kind === 'ground' ? 0 : null;
      if (burnt !== null) state.booster.fuel = 1 - (1 - RETURN_FUEL) * burnt;
    }
    if (state.phase !== 'surface') updateEnvironment(ctx, arrivalTime(), warmth);
    if (ship.crashIndicator && mode.kind !== 'hold'
      && state.environment.altitude > floorAltitude(bodies[ship.referenceBody]) + 100) ship.crashIndicator = false;
  }

  function init() {
    ctx.bus.on('action', () => action(state.launch.waitingFor));
    ctx.bus.on('ignite', () => action('ignition'));
    ctx.bus.on('separate', () => action('separation'));
    ctx.bus.on('setTarget', ({ body }) => setTarget(body));
    ctx.bus.on('land', land);
    ctx.bus.on('takeOff', takeOff);
    ctx.bus.on('toggleFastTravel', toggleFastTravel);
    ctx.bus.on('setTimeScale', ({ scale }) => {
      if (TIME_SCALES.includes(scale)) state.timeScaleTarget = scale;
    });

    if (state.phase === 'space') {
      const body = state.ship.referenceBody;
      resetLaunch();
      state.launch.events.forEach((e) => (e.done = true));
      state.launch.waitingFor = null;
      state.booster.attached = false;
      state.booster.landed = true;
      state.ship.landedOn = null;
      const radius = body === 'earth' ? bodies.earth.radius + EARTH_PARKING_ALTITUDE : orbitRadius(body);
      const u = bodyPosition(ctx, body).negate().setY(0).normalize();
      if (u.lengthSq() < 0.5) u.set(1, 0, 0);
      goToOrbit(body, u, perpendicular(u, new Vector3(0, 1, 0)), radius);
      sitePosition(SITES.earth!, state.booster);
    } else if (state.phase === 'landed' || state.phase === 'surface') {
      const body = state.ship.landedOn ?? 'earth';
      goToPad();
      if (body !== 'earth') state.booster.attached = false;
      state.launch.events.forEach((e) => (e.done = true));
      state.launch.waitingFor = null;
      const site = siteOf(body)!;
      mode = { kind: 'ground', body, local: sitePoint(site, bodies[body], SHIP_LANDING_OFFSET[body] ?? [0, 0, 0]), upright: uprightAt(site) };
      state.booster.attached = false;
      state.booster.landed = true;
      sitePosition(SITES.earth!, state.booster);
      state.ship.landedOn = body;
    } else {
      goToPad();
    }
    refresh();
  }

  function sitePosition(site: Site, out: { position: Vector3; orientation: Quaternion }) {
    const attitude = bodyOrientation(ctx, site.body);
    out.position.copy(sitePoint(site, bodies[site.body], BOOSTER_LANDING_OFFSET).applyQuaternion(attitude)).add(bodyPosition(ctx, site.body));
    out.orientation.copy(attitude.multiply(uprightAt(site)));
  }

  function update(dt: FrameTime) {
    handleInput(dt);
    advance(dt);
    refresh();
    steer(dt.real);
    booster.update(dt);
    advanceLaunch(dt.game);
    const usual = timeLimit();
    const moment = momentLimit();
    const { limit, reason } = moment && moment.limit < usual.limit ? moment : usual;
    state.timeLimitReason = limit < state.timeScaleTarget ? reason : null;
    state.timeScale = smooth(state.timeScale, Math.min(state.timeScaleTarget, limit), dt.real);
  }

  /** The people module moves the captain after `update`, so the readings for the captain come later. */
  function lateUpdate() {
    if (state.phase === 'surface') updateEnvironment(ctx, arrivalTime(), warmth);
  }

  return {
    init,
    update,
    lateUpdate,
    /** True when `toggleFastTravel` starts fast travel. */
    canFastTravel,
    /** The motion that controls the ship, for tests and the development page. */
    get mode() {
      return mode.kind;
    },
  };
}
