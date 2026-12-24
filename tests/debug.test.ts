import { expect, test } from 'vitest';
import { goToStart } from '../src/debug';
import { createSim } from './flight.harness';
import { SITES } from '../src/core/sites';

test('each debug start gives the correct state', () => {
  const state = (start: Parameters<typeof goToStart>[2]) => {
    const { ctx, flight } = createSim();
    goToStart(ctx, { init() {}, update: (_ctx, dt) => flight.update(dt) }, start);
    return ctx.state;
  };
  expect(state('countdown').launch.waitingFor).toBe('countdown');
  expect(state('climb')).toMatchObject({ phase: 'ascent', booster: { attached: true } });
  expect(state('separation').launch.waitingFor).toBe('separation');
  expect(state('earth-orbit')).toMatchObject({ phase: 'space', ship: { referenceBody: 'earth' }, booster: { landed: true } });
  expect(state('moon-orbit')).toMatchObject({ phase: 'space', ship: { referenceBody: 'moon', autopilot: 'orbit' } });
  expect(state('moon-landing').phase).toBe('landing');
  expect(state('moon-surface')).toMatchObject({ phase: 'landed', ship: { landedOn: 'moon' } });
  expect(state('mars-orbit')).toMatchObject({ phase: 'space', ship: { referenceBody: 'mars', autopilot: 'orbit' } });
  expect(state('mars-surface')).toMatchObject({ phase: 'landed', ship: { landedOn: 'mars', crashIndicator: false } });
  expect(state('mercury-orbit')).toMatchObject({ phase: 'space', ship: { referenceBody: 'mercury', autopilot: 'orbit' } });
  expect(state('mercury-landing').phase).toBe('landing');
  const mercury = state('mercury-surface');
  expect(mercury).toMatchObject({ phase: 'landed', ship: { landedOn: 'mercury', crashIndicator: false } });
  expect(mercury.environment.temperature).toBeGreaterThan(450);
  expect(mercury.environment.temperature).toBeLessThan(750);
  const night = state('moon-night');
  expect(night).toMatchObject({ phase: 'landed', ship: { landedOn: 'moon' } });
  expect(night.environment.temperature).toBeGreaterThan(100);
  expect(night.environment.temperature).toBeLessThan(125);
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
