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
  expect(state('venus-orbit')).toMatchObject({ phase: 'space', ship: { referenceBody: 'venus', autopilot: 'orbit' } });
  const venus = state('venus-surface');
  expect(venus).toMatchObject({ phase: 'landed', ship: { landedOn: 'venus', crashIndicator: false } });
  expect(venus.environment.alerts).toMatchObject({ pressure: 'failure', temperature: 'failure', aerodynamic: 'normal' });
  const night = state('moon-night');
  expect(night).toMatchObject({ phase: 'landed', ship: { landedOn: 'moon' } });
  expect(night.environment.temperature).toBeGreaterThan(100);
  expect(night.environment.temperature).toBeLessThan(125);
});

test('the ship takes off from Mars without a booster and returns to Earth', () => {
  const sim = createSim();
  goToStart(sim.ctx, { init() {}, update: (_ctx, dt) => sim.flight.update(dt) }, 'mars-surface');
  sim.record.alerts = {};
  sim.record.lowest = Infinity;
  sim.send('takeOff');
  sim.scale(3000);
  sim.until(() => sim.state().phase === 'space', 100);
  expect(sim.altitude('mars')).toBeCloseTo(SITES.mars!.orbitAltitude, -4);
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
