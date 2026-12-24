import { expect, test } from 'vitest';
import { goToStart } from '../src/debug';
import { createSim } from './flight.harness';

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
  const night = state('moon-night');
  expect(night).toMatchObject({ phase: 'landed', ship: { landedOn: 'moon' } });
  expect(night.environment.temperature).toBeGreaterThan(100);
  expect(night.environment.temperature).toBeLessThan(125);
});
