import { Quaternion, Vector3 } from 'three';
import { BOOSTER_HEIGHT, SITES, siteFrame } from '../core/sites';
import type { FrameTime, GameContext } from '../core/types';
import { BOOSTER_LANDING_OFFSET } from './config';
import { descentPosition, planDescent, type Descent } from './descent';
import { clamp, lookOrientation, smoothstep } from './math';
import { bodyOrientation, bodyPosition, bodyVelocity, sitePoint, spinVector } from './world';

/** The fuel that the booster keeps for the return. */
export const RETURN_FUEL = 0.25;

/** Moves the booster after the separation. While it is attached, the ship sets its position. */
export function createBooster(ctx: GameContext) {
  let flight: { descent: Descent; t: number } | null = null;

  function worldAt(descent: Descent, t: number, time: number): Vector3 {
    return descentPosition(descent, t).applyQuaternion(bodyOrientation(ctx, 'earth', time)).add(bodyPosition(ctx, 'earth', time));
  }

  return {
    /** True from the separation until the touchdown. */
    get flying() {
      return flight !== null && !ctx.state.booster.landed;
    },
    /** Game seconds until the touchdown. */
    get remaining() {
      return flight ? flight.descent.duration - flight.t : 0;
    },
    attach() {
      flight = null;
      Object.assign(ctx.state.booster, { attached: true, landed: false, fuel: 1, throttle: 0 });
    },
    /** Starts the return from the current position of the ship. It returns the flight duration in s. */
    separate(): number {
      const { booster, ship } = ctx.state;
      const toFixed = bodyOrientation(ctx, 'earth').invert();
      const relative = booster.position.clone().sub(bodyPosition(ctx, 'earth'));
      const surface = ship.velocity.clone().sub(bodyVelocity(ctx, 'earth'))
        .sub(new Vector3().crossVectors(spinVector(ctx, 'earth'), relative));
      const landing = sitePoint(SITES.earth!, ctx.bodies.earth, BOOSTER_LANDING_OFFSET);
      const descent = planDescent(
        relative.applyQuaternion(toFixed), surface.applyQuaternion(toFixed), landing,
        (angle) => clamp(270 + (angle * ctx.bodies.earth.radius) / 5000, 270, 4000), 900, 90,
      );
      flight = { descent, t: 0 };
      booster.attached = false;
      return descent.duration;
    },
    update(dt: FrameTime) {
      if (!flight) return;
      const { booster, time } = ctx.state;
      const { descent } = flight;
      flight.t = Math.min(descent.duration, flight.t + dt.game);
      const { t } = flight;
      const upright = siteFrame(SITES.earth!, ctx.bodies.earth, ctx.ephemeris, time).orientation;
      booster.position.copy(worldAt(descent, t, time));
      booster.landed = t >= descent.duration;
      if (booster.landed) {
        const relative = booster.position.clone().sub(bodyPosition(ctx, 'earth'));
        booster.velocity.copy(bodyVelocity(ctx, 'earth')).add(new Vector3().crossVectors(spinVector(ctx, 'earth'), relative));
        booster.orientation.copy(upright);
        booster.throttle = 0;
      } else {
        booster.velocity.copy(worldAt(descent, t + 0.5, time + 0.5)).sub(worldAt(descent, t - 0.5, time - 0.5));
        let desired: Quaternion = upright;
        const boostback = t > 8 && t < 60;
        if (boostback) {
          const up = booster.position.clone().sub(bodyPosition(ctx, 'earth')).normalize();
          const toSite = worldAt(descent, descent.duration, time).sub(booster.position);
          toSite.addScaledVector(up, -toSite.dot(up)).normalize();
          desired = lookOrientation(toSite, up);
        }
        booster.orientation.rotateTowards(desired, 1.5 * dt.real);
        booster.throttle = boostback ? 0.8 : t > descent.duration - 30 ? 0.7 : 0;
      }
      booster.fuel = RETURN_FUEL - 0.1 * smoothstep((t - 8) / 52) - 0.1 * smoothstep((t - descent.duration + 30) / 30);
    },
    /** Places an attached booster below the ship. */
    follow() {
      const { booster, ship } = ctx.state;
      booster.orientation.copy(ship.orientation);
      booster.velocity.copy(ship.velocity);
      booster.position.copy(ship.position).addScaledVector(new Vector3(0, 1, 0).applyQuaternion(ship.orientation), -BOOSTER_HEIGHT);
    },
  };
}
