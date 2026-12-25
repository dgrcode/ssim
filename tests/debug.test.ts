import { expect, test } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { BOOSTER_LANDING_OFFSET } from '../src/flight/config';
import { sunVisible } from '../src/flight/environment';
import { sitePoint } from '../src/flight/world';
import { goToStart, STARTS } from '../src/debug';
import { createSim } from './flight.harness';
import { isMoon, MOON_IDS } from '../src/core/moons';
import { SITES, siteFrame } from '../src/core/sites';
import type { BodyId, GameContext, GameState } from '../src/core/types';

type Start = Parameters<typeof goToStart>[2];

const contextAt = (start: Start) => {
  const { ctx, flight } = createSim();
  goToStart(ctx, { init() {}, update: (_ctx, dt) => flight.update(dt) }, start);
  return ctx;
};
const stateAt = (start: Start) => contextAt(start).state;

/** The moons stand for all of `MOON_IDS`: the held orbit, dense air, and the sites where the Sun does not set. */
const MOONS = ['phobos', 'titan', 'miranda', 'pluto'] as const;
const GROUND_BODIES = ['earth', 'moon', 'mercury', 'venus', 'mars', ...MOONS] as const;
const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const;

/** The sine of the angle of the Sun above the horizon at the site of `body`. */
const sunHeight = (state: GameState, { bodies, ephemeris }: GameContext, body: BodyId) => {
  const { origin, orientation } = siteFrame(SITES[body]!, bodies[body], ephemeris, state.time);
  return ephemeris.position('sun', state.time, new Vector3()).sub(origin).normalize().dot(new Vector3(0, 1, 0).applyQuaternion(orientation));
};

const EXPECTED: Partial<Record<Start, object>> = {
  countdown: { launch: { waitingFor: 'countdown' } },
  climb: { phase: 'ascent', booster: { attached: true } },
  separation: { launch: { waitingFor: 'separation' } },
  'earth-orbit': { booster: { landed: true } },
  'venus-surface': { environment: { alerts: { pressure: 'failure', temperature: 'failure', aerodynamic: 'normal' } } },
};
for (const body of GROUND_BODIES) {
  EXPECTED[`${body}-orbit`] = { ...EXPECTED[`${body}-orbit`], phase: 'space', ship: { referenceBody: body, autopilot: 'orbit' } };
  EXPECTED[`${body}-landing`] = { phase: 'landing', ship: { referenceBody: body } };
  for (const place of ['surface', 'far', 'dawn', 'night'] as const) EXPECTED[`${body}-${place}`] = { ...EXPECTED[`${body}-${place}`], phase: 'landed', ship: { landedOn: body, crashIndicator: false } };
}
for (const body of GIANTS) {
  EXPECTED[`${body}-orbit`] = { phase: 'space', ship: { referenceBody: body, autopilot: 'orbit', crashIndicator: false } };
  EXPECTED[`${body}-clouds`] = { phase: 'space', ship: { referenceBody: body } };
  EXPECTED[`${body}-floor`] = { phase: 'space', ship: { referenceBody: body, autopilot: 'hold' }, environment: { alerts: { pressure: 'failure' } } };
}

const tested = STARTS.filter((start) => {
  const body = start.split('-')[0]!;
  return !isMoon(body as BodyId) || (MOONS as readonly string[]).includes(body);
});

test.each(tested)('the debug start %s gives the correct state', (start) => {
  const ctx = contextAt(start);
  expect(EXPECTED[start]).toBeDefined();
  expect(ctx.state).toMatchObject(EXPECTED[start]!);
  const [body, place] = start.split('-') as [BodyId, string];
  if (place === 'landing' || place === 'surface') expect(sunHeight(ctx.state, ctx, body)).toBeGreaterThan(0.4);
  if (place === 'dawn') {
    expect(sunHeight(ctx.state, ctx, body)).toBeGreaterThan(0.05);
    expect(sunHeight(ctx.state, ctx, body)).toBeLessThan(0.25);
  }
  if (place === 'night') expect(sunHeight(ctx.state, ctx, body)).toBeLessThan(body === 'miranda' ? 0.2 : -0.29);
  if (place === 'clouds') expect(Math.abs(ctx.state.environment.altitude)).toBeLessThan(25_000);
}, 15_000);

test.each(['ganymede', 'tethys'] as const)('the surface start of %s is not in an eclipse', (body) => {
  const ctx = contextAt(`${body}-surface`);
  expect(sunVisible(ctx, ctx.state.ship.position)).toBe(1);
  expect(sunHeight(ctx.state, ctx, body)).toBeGreaterThan(0.1);
}, 15_000);

test('each moon has the starts of a visit', () => {
  for (const body of MOON_IDS) expect(STARTS.filter((start) => start.startsWith(`${body}-`))).toHaveLength(6);
});

test.each<[Start, BodyId, number, number]>([
  ['mercury-surface', 'mercury', 450, 750],
  ['moon-night', 'moon', 100, 125],
  ['titan-surface', 'titan', 90, 97],
  ['pluto-night', 'pluto', 35, 50],
])('the debug start %s has the correct temperature', (start, landedOn, low, high) => {
  const state = stateAt(start);
  expect(state).toMatchObject({ phase: 'landed', ship: { landedOn, crashIndicator: false } });
  expect(state.environment.temperature).toBeGreaterThan(low);
  expect(state.environment.temperature).toBeLessThan(high);
});

test.each(['mars', 'mercury'] as const)('the ship takes off from %s without a booster and returns to Earth', (planet) => {
  const sim = createSim();
  goToStart(sim.ctx, { init() {}, update: (_ctx, dt) => sim.flight.update(dt) }, `${planet}-surface`);
  sim.record.alerts = {};
  sim.record.lowest = Infinity;
  sim.send('takeOff');
  sim.scale(3000);
  sim.until(() => sim.state().phase === 'space', 100);
  expect(sim.altitude(planet)).toBeCloseTo(SITES[planet]!.orbitAltitude, -4);
  sim.send('setTarget', { body: 'earth' });
  sim.send('land');
  sim.until(() => sim.state().phase === 'landed', 900);
  expect(sim.state().ship).toMatchObject({ landedOn: 'earth', crashIndicator: false });
  expect(sim.record.lowest).toBeGreaterThan(-1);
  for (const level of Object.values(sim.record.alerts)) expect(level).toBeLessThan(3);
}, 30_000);

test('the landing on Venus stays slow in the dense air', () => {
  const sim = createSim();
  goToStart(sim.ctx, { init() {}, update: (_ctx, dt) => sim.flight.update(dt) }, 'venus-orbit');
  sim.record.alerts = {};
  sim.record.lowest = Infinity;
  sim.send('land');
  sim.scale(100);
  sim.until(() => sim.state().phase === 'landed', 900);
  expect(sim.record.alerts.aerodynamic).toBe(0);
  expect(sim.record.lowest).toBeGreaterThan(-1);
}, 30_000);

test('the ship takes off from Venus on a booster, the booster lands, and the ship returns to Earth', () => {
  const sim = createSim();
  goToStart(sim.ctx, { init() {}, update: (_ctx, dt) => sim.flight.update(dt) }, 'venus-surface');
  sim.record.lowest = Infinity;
  sim.send('takeOff');
  expect(sim.state()).toMatchObject({ phase: 'launchpad', booster: { attached: true }, ship: { referenceBody: 'venus' } });
  sim.scale(100);
  sim.send('action');
  sim.until(() => sim.state().launch.waitingFor === 'ignition');
  sim.send('action');
  sim.record.alerts = {};
  sim.until(() => sim.state().launch.waitingFor === 'separation');
  sim.send('action');
  let strongest = 0;
  const speed = new Vector3();
  let time = sim.state().time;
  const velocity = () => sim.state().ship.velocity.clone().sub(sim.ctx.ephemeris.velocity('venus', sim.state().time, new Vector3()));
  speed.copy(velocity());
  sim.scale(10);
  sim.until(() => sim.state().phase === 'space', 900, () => {
    const { ship, time: now } = sim.state();
    if (now - time < 1) return;
    const up = ship.position.clone().sub(sim.ctx.ephemeris.position('venus', now, new Vector3()));
    const next = velocity();
    const felt = next.clone().sub(speed).divideScalar(now - time).addScaledVector(up.clone().normalize(), sim.ctx.bodies.venus.mu / up.lengthSq());
    strongest = Math.max(strongest, felt.length() / 9.81);
    speed.copy(next);
    time = now;
  });
  expect(sim.state().launch.clock).toBeLessThan(910);
  expect(strongest).toBeLessThan(4);
  sim.scale(100);
  sim.until(() => sim.state().booster.landed);
  expect(sim.record.alerts.aerodynamic).toBeLessThan(3);
  expect(sim.altitude('venus')).toBeCloseTo(SITES.venus!.orbitAltitude, -4);
  const venus = sim.ctx.ephemeris.position('venus', sim.state().time, new Vector3());
  const spot = sitePoint(SITES.venus!, sim.ctx.bodies.venus, BOOSTER_LANDING_OFFSET)
    .applyQuaternion(sim.ctx.ephemeris.orientation('venus', sim.state().time, new Quaternion())).add(venus);
  expect(sim.state().booster.position.distanceTo(spot)).toBeLessThan(0.1);
  sim.scale(3000);
  sim.send('setTarget', { body: 'earth' });
  sim.send('land');
  sim.until(() => sim.state().phase === 'landed', 900);
  expect(sim.state().ship).toMatchObject({ landedOn: 'earth', crashIndicator: false });
  expect(sim.record.lowest).toBeGreaterThan(-1);
  sim.send('takeOff');
  expect(sim.state()).toMatchObject({ phase: 'launchpad', booster: { attached: true }, ship: { referenceBody: 'earth' } });
}, 60_000);
