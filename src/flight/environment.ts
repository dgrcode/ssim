import { Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { discVisibility } from '../core/discVisibility';
import { AIRLESS_GROUND, airlessGroundTemperature, alertsFor, heatingTemperature, sampleAtmosphere, spaceTemperature, sunlightTemperature, thinAirTemperature } from './atmosphere';
import { SPEED_OF_LIGHT } from './config';
import { clamp } from './math';
import { bodyIds, bodyPosition, bodyVelocity, referenceBodyAt, relativeGravity, spinVector } from './world';

/** The game time in s that the ship and the suit need to become warm or cold when the sunlight changes. */
const SHIP_DELAY = 120;
const SUIT_DELAY = 10;
/** The temperature in K that agrees with the heat from the night side of a body, with and without an atmosphere. */
const NIGHT_GLOW = { air: 255, noAir: 100 };

/** The heat capacity of air in J/(kg·K). It gives the warm air in front of a slow flyer. */
const AIR_HEAT = 1000;

/** The sunlight that the thermometer shows, from 0 to 1. It follows the real sunlight with a delay. */
export interface Warmth {
  sunny: number;
  /** The game time of the last change. `null` before the first change. */
  time: number | null;
}

/** The visible part of the Sun behind all planets and moons, from 0 to 1. */
export function sunVisible(ctx: GameContext, position: Vector3): number {
  const toSun = bodyPosition(ctx, 'sun').sub(position);
  const sunSize = Math.asin(Math.min(ctx.bodies.sun.radius / toSun.length(), 1));
  return bodyIds(ctx).filter((id) => id !== 'sun').reduce((visible, id) => {
    const toBody = bodyPosition(ctx, id).sub(position);
    return visible * discVisibility(toBody.angleTo(toSun), Math.asin(Math.min(ctx.bodies[id].radius / toBody.length(), 1)), sunSize);
  }, 1);
}

/** The local solar time in hours at `relative` to the center of a body. */
function solarHour(ctx: GameContext, id: BodyId, relative: Vector3): number {
  const axis = spinVector(ctx, id).normalize();
  const meridian = relative.clone().addScaledVector(axis, -relative.dot(axis)).normalize();
  const east = axis.cross(meridian);
  const toSun = bodyPosition(ctx, 'sun').sub(bodyPosition(ctx, id));
  return 12 - (Math.atan2(toSun.dot(east), toSun.dot(meridian)) * 12) / Math.PI;
}

/** Writes all readings for the ship, or for the captain in the phase `surface`. */
export function updateEnvironment(ctx: GameContext, arrivalTime: number | null, warmth: Warmth): void {
  const { state, bodies } = ctx;
  const walking = state.phase === 'surface' && state.captain.position.distanceTo(state.ship.position) < 1e7;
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
  const sunny = walking && !state.captain.sunlit ? 0 : sunVisible(ctx, subject.position);
  const passed = warmth.time === null ? Infinity : Math.max(0, state.time - warmth.time);
  warmth.sunny += (sunny - warmth.sunny) * (1 - Math.exp(-passed / (walking ? SUIT_DELAY : SHIP_DELAY)));
  warmth.time = state.time;
  let temperature: number;
  if (air) {
    const still = thinAirTemperature(body, air, altitude, solarHour(ctx, reference, relative));
    temperature = walking ? still + (speed * speed) / (2 * AIR_HEAT) : (still ** 4 + heatingTemperature(air.density, speed) ** 4) ** 0.25;
  } else if (body.kind === 'star') {
    temperature = sunlight;
  } else {
    const near = body.atmosphere ? 0 : clamp(1 - altitude / 10e3, 0, 1);
    const up = relative.clone().normalize();
    const east = spinVector(ctx, reference).cross(up).normalize();
    const toSun = bodyPosition(ctx, 'sun').sub(subject.position).normalize();
    const space = spaceTemperature(sunlight, warmth.sunny, body.atmosphere ? NIGHT_GLOW.air : Math.min(NIGHT_GLOW.noAir, body.surfaceTemperature), relative.length(), body.radius);
    temperature = space + (airlessGroundTemperature(sunlight, toSun.dot(up), toSun.dot(east), warmth.sunny, AIRLESS_GROUND[reference]) - space) * near;
  }

  const env = state.environment;
  env.altitude = altitude;
  env.speed = speed;
  env.gravity = relativeGravity(ctx, reference, relative).length();
  env.pressure = air?.pressure ?? 0;
  env.density = air?.density ?? 0;
  env.temperature = temperature;
  env.atmosphere = air ? body.atmosphere : null;
  env.alerts = alertsFor(env.atmosphere, env.pressure, env.density, temperature, speed, body.temperatureLimits);
  env.targetDistance = state.target
    ? Math.max(0, subject.position.distanceTo(bodyPosition(ctx, state.target)) - bodies[state.target].radius)
    : null;
  env.arrivalTime = arrivalTime;
  env.radioDelay = Math.max(0, subject.position.distanceTo(bodyPosition(ctx, 'earth')) - bodies.earth.radius) / SPEED_OF_LIGHT;
}
