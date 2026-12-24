import { expect, test } from 'vitest';
import { goToStart } from '../src/debug';
import { createSim } from './flight.harness';
import { SITES } from '../src/core/sites';
import type { BodyId } from '../src/core/types';

type Start = Parameters<typeof goToStart>[2];

const stateAt = (start: Start) => {
  const { ctx, flight } = createSim();
  goToStart(ctx, { init() {}, update: (_ctx, dt) => flight.update(dt) }, start);
  return ctx.state;
};

test.each<[Start, object]>([
  ['countdown', { launch: { waitingFor: 'countdown' } }],
  ['climb', { phase: 'ascent', booster: { attached: true } }],
  ['separation', { launch: { waitingFor: 'separation' } }],
  ['earth-orbit', { phase: 'space', ship: { referenceBody: 'earth' }, booster: { landed: true } }],
  ['moon-orbit', { phase: 'space', ship: { referenceBody: 'moon', autopilot: 'orbit' } }],
  ['moon-landing', { phase: 'landing' }],
  ['moon-surface', { phase: 'landed', ship: { landedOn: 'moon' } }],
  ['mars-orbit', { phase: 'space', ship: { referenceBody: 'mars', autopilot: 'orbit' } }],
  ['mars-surface', { phase: 'landed', ship: { landedOn: 'mars', crashIndicator: false } }],
  ['mercury-orbit', { phase: 'space', ship: { referenceBody: 'mercury', autopilot: 'orbit' } }],
  ['mercury-landing', { phase: 'landing' }],
])('the debug start %s gives the correct state', (start, expected) => {
  expect(stateAt(start)).toMatchObject(expected);
});

test.each<[Start, BodyId, number, number]>([
  ['mercury-surface', 'mercury', 450, 750],
  ['moon-night', 'moon', 100, 125],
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
