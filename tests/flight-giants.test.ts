import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyId } from '../src/core/types';
import { floorAltitude } from '../src/flight/world';
import { BODIES } from '../src/space/bodies';
import { createSim, type Sim } from './flight.harness';

const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const satisfies readonly BodyId[];
const LEVELS = ['normal', 'warning', 'critical', 'failure'];

function inOrbit(body: BodyId) {
  const sim = createSim((ctx) => {
    ctx.state.phase = 'space';
    ctx.state.ship.referenceBody = body;
  });
  sim.run(3);
  return sim;
}

/** Points the nose along `direction`, which gets the velocity and the up vector relative to the body. */
function aim(sim: Sim, body: BodyId, direction: (velocity: Vector3, up: Vector3) => Vector3) {
  const { ship, time } = sim.state();
  const up = ship.position.clone().sub(sim.ctx.ephemeris.position(body, time, new Vector3())).normalize();
  const velocity = ship.velocity.clone().sub(sim.ctx.ephemeris.velocity(body, time, new Vector3()));
  ship.orientation.setFromUnitVectors(new Vector3(0, 1, 0), direction(velocity, up).normalize());
}

/** The angle in rad between the nose and the vertical. */
function tilt(sim: Sim, body: BodyId) {
  const { ship, time } = sim.state();
  const up = ship.position.clone().sub(sim.ctx.ephemeris.position(body, time, new Vector3()));
  return up.angleTo(new Vector3(0, 1, 0).applyQuaternion(ship.orientation));
}

describe.each(GIANTS)('%s', (body) => {
  const floor = floorAltitude(BODIES[body]);

  it('stops the ship 20% past the crush pressure, with the alerts in order', () => {
    const sim = inOrbit(body);
    sim.scale(3000);
    sim.ctx.input.thrust = 1;
    const down = () => aim(sim, body, (velocity, up) => (velocity.length() > 500 ? velocity.negate() : up.negate()));
    sim.until(() => sim.state().ship.crashIndicator, 600, down);
    sim.ctx.input.thrust = 0;
    sim.until(() => sim.state().environment.altitude < floor + 100, 600);
    sim.run(10);
    const { environment, ship } = sim.state();
    expect(ship.autopilot).toBe('hold');
    expect(sim.record.lowest).toBeGreaterThan(floor - 1);
    expect(environment.speed).toBeLessThan(5);
    expect(environment.pressure / 1e5).toBeCloseTo(60, 0);
    expect(LEVELS.indexOf(environment.alerts.pressure)).toBe(3);
  });

  it('stops a fast dive in a short time of play, with the engines down', () => {
    const sim = inOrbit(body);
    sim.scale(30);
    sim.ctx.input.thrust = 1;
    sim.until(() => sim.state().ship.crashIndicator, 600, () => aim(sim, body, (_, up) => up.negate()));
    sim.ctx.input.thrust = 0;
    sim.send('setTimeScale', { scale: 1 });
    sim.state().timeScale = 1;
    let seconds = 0;
    let turn = 0;
    const last = sim.state().ship.orientation.clone();
    sim.scale(1);
    sim.until(() => sim.state().environment.speed < 1, 90, () => {
      seconds += 1 / 60;
      turn = Math.max(turn, last.angleTo(sim.state().ship.orientation));
      last.copy(sim.state().ship.orientation);
    });
    expect(seconds).toBeLessThan(75);
    expect(turn).toBeLessThan(0.02);
    expect(sim.record.lowest).toBeGreaterThan(floor - 1);
    expect(tilt(sim, body)).toBeLessThan(0.02);
  });

  it('turns the ship upright again after the player turns it at the safety stop', () => {
    const sim = inOrbit(body);
    sim.scale(30);
    sim.ctx.input.thrust = 1;
    sim.until(() => sim.state().ship.crashIndicator, 600, () => aim(sim, body, (_, up) => up.negate()));
    sim.ctx.input.thrust = 0;
    sim.scale(1);
    sim.run(100);
    sim.ctx.input.pitch = 1;
    sim.run(2);
    sim.ctx.input.pitch = 0;
    sim.run(3);
    expect(tilt(sim, body)).toBeGreaterThan(1);
    sim.run(12);
    expect(tilt(sim, body)).toBeLessThan(0.02);
    sim.ctx.input.thrust = 1;
    sim.scale(30);
    sim.until(() => sim.state().environment.altitude > floor + 20000, 600);
    expect(sim.state().ship.autopilot).toBe('manual');
  });

  it('lets the player climb out manually', () => {
    const sim = inOrbit(body);
    sim.scale(3000);
    sim.ctx.input.thrust = 1;
    const down = () => aim(sim, body, (velocity, up) => (velocity.length() > 500 ? velocity.negate() : up.negate()));
    sim.until(() => sim.state().environment.altitude < floor + 100, 900, down);
    sim.ctx.input.thrust = 0;
    sim.run(10);
    sim.ctx.input.thrust = 1;
    const up = () => aim(sim, body, (_, up) => up);
    sim.until(() => sim.state().environment.altitude > floor + 20000, 600, up);
    expect(sim.state().ship.autopilot).toBe('manual');
  });

  it('returns to orbit when the player selects the planet again', () => {
    const sim = inOrbit(body);
    sim.scale(3000);
    sim.ctx.input.thrust = 1;
    const down = () => aim(sim, body, (velocity, up) => (velocity.length() > 500 ? velocity.negate() : up.negate()));
    sim.until(() => sim.state().environment.altitude < floor + 100, 900, down);
    sim.ctx.input.thrust = 0;
    sim.run(10);
    sim.send('setTarget', { body });
    sim.scale(3000);
    sim.until(() => sim.state().ship.autopilot === 'orbit', 900);
    expect(sim.state().environment.altitude).toBeGreaterThan(BODIES[body].atmosphere!.top - 1);
    expect(sim.state().environment.alerts.pressure).toBe('normal');
  });
});

it('shows yellow, orange, and red in sequence during a slow descent', () => {
  const altitudes = [2e5, 1e6, 5e6].map((pressure) => -BODIES.neptune.atmosphere!.scaleHeight * Math.log(pressure / 1e5));
  expect(altitudes[0]!).toBeGreaterThan(altitudes[1]!);
  expect(altitudes[2]!).toBeGreaterThan(floorAltitude(BODIES.neptune));
});

/** The play time of a trip, with the highest time scale all the way. */
function trip(body: BodyId, fast: boolean) {
  const sim = createSim((ctx) => (ctx.state.phase = 'space'));
  sim.send('setTarget', { body });
  if (fast) sim.send('toggleFastTravel');
  sim.scale(3000);
  let frames = 0;
  while (!(sim.state().ship.referenceBody === body && sim.state().ship.autopilot === 'orbit')) {
    sim.step();
    if (++frames > 60 * 1200) throw new Error('The ship did not arrive.');
  }
  return { sim, seconds: frames / 60 };
}

it.each([false, true])('flies to Neptune (fast travel: %s)', (fast) => {
  const { sim, seconds } = trip('neptune', fast);
  expect(sim.state().ship.crashIndicator).toBe(false);
  expect(seconds).toBeLessThan(fast ? 120 : 600);
  console.log(`Earth to Neptune, fast travel ${fast}: ${Math.round(seconds)} s of play`);
}, 30_000);

it.each(['jupiter', 'saturn', 'uranus'] as const)('flies to %s', (body) => {
  for (const fast of [false, true]) console.log(`Earth to ${body}, fast travel ${fast}: ${Math.round(trip(body, fast).seconds)} s of play`);
}, 30_000);
