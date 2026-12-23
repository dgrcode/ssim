import { describe, expect, it } from 'vitest';
import { airFactor, computeMix, countdownBeat, raisedAlert, type MixInput } from '../src/audio/mix';

const mix = (input: Partial<MixInput>) => computeMix({ phase: 'ascent', view: 'third-person', density: 1.225, speed: 0, throttle: 0, distance: 100, fastTravel: 0, ...input });

describe('sound rules', () => {
  it('is silent in third-person view in space', () => {
    const m = mix({ phase: 'space', density: 0, speed: 7800, throttle: 1 });
    expect([m.engine, m.crackle, m.wind, m.hum, m.breathing, m.world]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('always has sound inside the ship, muffled', () => {
    const inside = mix({ phase: 'space', view: 'first-person', density: 0, throttle: 1 });
    expect(inside.ear).toBe('cabin');
    expect(inside.engine).toBeGreaterThan(0.3);
    expect(inside.hum).toBeGreaterThan(0);
    expect(inside.engineTone).toBeLessThan(mix({ throttle: 1 }).engineTone);
  });

  it('follows the air density and the distance outside', () => {
    expect(airFactor(0)).toBe(0);
    expect(airFactor(1.225)).toBe(1);
    expect(mix({ throttle: 1, density: 0.1 }).engine).toBeLessThan(mix({ throttle: 1 }).engine);
    expect(mix({ throttle: 1, distance: 3000 }).engine).toBeLessThan(mix({ throttle: 1 }).engine);
  });

  it('has breathing only in the helmet and music only on the crew screen', () => {
    expect(mix({ phase: 'surface', view: 'first-person', density: 0 }).breathing).toBe(1);
    expect(mix({ phase: 'surface', density: 0 }).breathing).toBe(0);
    expect(mix({ phase: 'crew' }).music).toBe(1);
    expect(mix({ phase: 'space' }).music).toBe(0);
  });

  it('keeps all levels from 0 to 1', () => {
    const m = mix({ throttle: 5, speed: 1e5, density: 90, distance: 0 });
    for (const v of [m.engine, m.crackle, m.wind, m.world]) expect(v).toBeLessThanOrEqual(1);
  });

  it('reports only alerts that become worse', () => {
    expect(raisedAlert({ pressure: 'normal' }, { pressure: 'critical' })).toBe(2);
    expect(raisedAlert({ pressure: 'critical' }, { pressure: 'warning' })).toBe(0);
  });

  it('beeps once for each countdown second', () => {
    let clock = -10;
    const beats: number[] = [];
    while (clock < 0.5) {
      const next = clock + 1 / 60;
      const beat = countdownBeat(clock, next);
      if (beat !== null) beats.push(beat);
      clock = next;
    }
    expect(beats).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  });
});
