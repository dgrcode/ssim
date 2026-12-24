import { Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { airlessGroundTemperature, alertsFor, heatingTemperature, sampleAtmosphere, sunlightTemperature } from './atmosphere';
import { SPEED_OF_LIGHT } from './config';
import { clamp } from './math';
import { bodyPosition, bodyVelocity, referenceBodyAt, relativeGravity, spinVector } from './world';

/** Writes all readings for the ship, or for the captain in the phase `surface`. */
export function updateEnvironment(ctx: GameContext, arrivalTime: number | null): void {
  const { state, bodies } = ctx;
  const walking = state.phase === 'surface' && state.captain.position.distanceTo(state.ship.position) < 1e5;
  const subject = walking ? state.captain : state.ship;
  const reference: BodyId = walking ? referenceBodyAt(ctx, subject.position) : state.ship.referenceBody;
  const body = bodies[reference];
  const relative = subject.position.clone().sub(bodyPosition(ctx, reference));
  const altitude = relative.length() - body.radius;
  const inertial = subject.velocity.clone().sub(bodyVelocity(ctx, reference));
  const surface = inertial.clone().sub(new Vector3().crossVectors(spinVector(ctx, reference), relative));
  const air = sampleAtmosphere(body, altitude);
  // The frame of `captain.velocity` is not part of the contract, so this accepts world and ground-relative values.
  const speed = walking
    ? Math.min(surface.length(), subject.velocity.length())
    : (state.ship.landedOn !== null || air ? surface : inertial).length();

  const sunlight = sunlightTemperature(subject.position.distanceTo(bodyPosition(ctx, 'sun')), bodies.sun.radius);
  let temperature: number;
  if (air) {
    temperature = (air.temperature ** 4 + heatingTemperature(air.density, speed) ** 4) ** 0.25;
  } else if (body.kind === 'star') {
    temperature = sunlight;
  } else {
    const near = body.atmosphere ? 0 : clamp(1 - altitude / 10e3, 0, 1);
    const up = relative.clone().normalize();
    const east = spinVector(ctx, reference).cross(up).normalize();
    const toSun = bodyPosition(ctx, 'sun').sub(subject.position).normalize();
    temperature = sunlight + (airlessGroundTemperature(sunlight, toSun.dot(up), toSun.dot(east)) - sunlight) * near;
  }

  const env = state.environment;
  env.altitude = altitude;
  env.speed = speed;
  env.gravity = relativeGravity(ctx, reference, relative).length();
  env.pressure = air?.pressure ?? 0;
  env.density = air?.density ?? 0;
  env.temperature = temperature;
  env.atmosphere = air ? body.atmosphere : null;
  env.alerts = alertsFor(env.atmosphere, env.pressure, env.density, temperature, speed);
  env.targetDistance = state.target
    ? Math.max(0, subject.position.distanceTo(bodyPosition(ctx, state.target)) - bodies[state.target].radius)
    : null;
  env.arrivalTime = arrivalTime;
  env.radioDelay = Math.max(0, subject.position.distanceTo(bodyPosition(ctx, 'earth')) - bodies.earth.radius) / SPEED_OF_LIGHT;
}
