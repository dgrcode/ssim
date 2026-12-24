import { Quaternion, Vector3 } from 'three';
import { BOOSTER_HEIGHT, SITES, siteFrame } from '../core/sites';
import type { BodyId, FrameTime, GameContext } from '../core/types';
import { sampleAtmosphere } from './atmosphere';
import { planReturn, type BoosterReturn } from './boosterReturn';
import { BOOSTER_LANDING_OFFSET } from './config';
import { smoothstep } from './math';
import { bodyOrientation, bodyPosition, bodyVelocity, sitePoint, spinVector } from './world';

/** The fuel that the booster keeps for the return. */
export const RETURN_FUEL = 0.25;

/** The time in s from the start of the boostback burn to its full power. */
const BURN_BUILD_UP = 2;
/** The angular acceleration in rad/s² of the gas thrusters at full power. */
const THRUSTER_POWER = 0.09;
/** Above this air density in kg/m³, the fins turn the booster, and not the thrusters. */
const FIN_DENSITY = 0.02;

/** The rotation vector from `a` to `b`, in the local axes of `a`. */
function turnBetween(a: Quaternion, b: Quaternion): Vector3 {
  const q = a.clone().invert().multiply(b);
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const sine = Math.hypot(q.x, q.y, q.z);
  return new Vector3(q.x, q.y, q.z).multiplyScalar(sine > 1e-9 ? (2 * Math.atan2(sine, q.w)) / sine : 2);
}

/** Moves the booster after the separation. While it is attached, the ship sets its position. */
export function createBooster(ctx: GameContext) {
  let flight: { plan: BoosterReturn; t: number } | null = null;
  /** The body of the last launch. */
  let home: BodyId = 'earth';

  function worldAt(plan: BoosterReturn, t: number, time: number): Vector3 {
    return plan.position(t).applyQuaternion(bodyOrientation(ctx, home, time)).add(bodyPosition(ctx, home, time));
  }

  /** The torque of the thrusters that gives the planned rotation, in local axes. */
  function thrusters(plan: BoosterReturn, t: number, density: number, out: Vector3): void {
    out.set(0, 0, 0);
    if (density > FIN_DENSITY) return;
    const h = 0.3;
    const now = plan.orientation(t);
    out.copy(turnBetween(now, plan.orientation(t + h))).add(turnBetween(now, plan.orientation(t - h)));
    out.divideScalar(h * h * THRUSTER_POWER).clampLength(0, 1);
  }

  return {
    /** True from the separation until the touchdown. */
    get flying() {
      return flight !== null && !ctx.state.booster.landed;
    },
    /** Game seconds until the touchdown. */
    get remaining() {
      return flight ? flight.plan.duration - flight.t : 0;
    },
    attach(body: BodyId = 'earth') {
      home = body;
      flight = null;
      Object.assign(ctx.state.booster, { attached: true, landed: false, returning: false, fuel: 1, throttle: 0 });
      ctx.state.booster.thrusters.set(0, 0, 0);
    },
    /** Starts the return from the current position of the ship. It returns the flight duration in s. */
    separate(): number {
      const { booster, ship, time } = ctx.state;
      const toFixed = bodyOrientation(ctx, home).invert();
      const relative = booster.position.clone().sub(bodyPosition(ctx, home));
      const surface = ship.velocity.clone().sub(bodyVelocity(ctx, home))
        .sub(new Vector3().crossVectors(spinVector(ctx, home), relative));
      const upright = siteFrame(SITES[home]!, ctx.bodies[home], ctx.ephemeris, time).orientation;
      const plan = planReturn(
        { position: relative.applyQuaternion(toFixed), velocity: surface.applyQuaternion(toFixed), orientation: toFixed.clone().multiply(booster.orientation) },
        sitePoint(SITES[home]!, ctx.bodies[home], BOOSTER_LANDING_OFFSET),
        new Vector3(0, 0, 1).applyQuaternion(upright).applyQuaternion(toFixed),
        ctx.bodies[home],
      );
      flight = { plan, t: 0 };
      booster.attached = false;
      return plan.duration;
    },
    update(dt: FrameTime) {
      if (!flight) return;
      const { booster, time } = ctx.state;
      const { plan } = flight;
      flight.t = Math.min(plan.duration, flight.t + dt.game);
      const { t } = flight;
      booster.position.copy(worldAt(plan, t, time));
      const relative = booster.position.clone().sub(bodyPosition(ctx, home));
      booster.density = sampleAtmosphere(ctx.bodies[home], relative.length() - ctx.bodies[home].radius)?.density ?? 0;
      booster.landed = t >= plan.duration;
      booster.returning = t >= plan.boostback[0] + BURN_BUILD_UP;
      booster.throttle = plan.throttle(t);
      if (booster.landed) {
        booster.velocity.copy(bodyVelocity(ctx, home)).add(new Vector3().crossVectors(spinVector(ctx, home), relative));
        booster.orientation.copy(siteFrame(SITES[home]!, ctx.bodies[home], ctx.ephemeris, time).orientation);
        booster.thrusters.set(0, 0, 0);
      } else {
        const from = Math.max(t - 0.5, 0);
        const to = Math.min(t + 0.5, plan.duration);
        booster.velocity.copy(worldAt(plan, to, time + to - t)).sub(worldAt(plan, from, time + from - t)).divideScalar(to - from);
        booster.orientation.copy(bodyOrientation(ctx, home, time).multiply(plan.orientation(t)));
        thrusters(plan, t, booster.density, booster.thrusters);
      }
      const [from, to] = plan.boostback;
      booster.fuel = RETURN_FUEL - 0.12 * smoothstep((t - from) / (to - from)) - 0.08 * smoothstep((t - plan.landingBurn) / (plan.duration - plan.landingBurn));
    },
    /** Places an attached booster below the ship. */
    follow() {
      const { booster, ship } = ctx.state;
      booster.orientation.copy(ship.orientation);
      booster.velocity.copy(ship.velocity);
      booster.position.copy(ship.position).addScaledVector(new Vector3(0, 1, 0).applyQuaternion(ship.orientation), -BOOSTER_HEIGHT);
      booster.density = ctx.state.environment.density;
    },
  };
}
