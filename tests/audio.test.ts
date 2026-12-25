import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STEP_SURFACES, STEP_VARIANTS, stepTone } from '../src/audio/footsteps';
import { airFactor } from '../src/core/air';
import { computeMix, countdownBeat, raisedAlert, type MixInput } from '../src/audio/mix';

const mix = (input: Partial<MixInput>) => computeMix({ phase: 'ascent', view: 'third-person', density: 1.225, speed: 0, throttle: 0, distance: 100, fastTravel: 0, quad: null, jets: 0, ...input });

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

describe('footsteps', () => {
  it('has a recording for each variant that starts at once and does not clip', () => {
    for (const surface of STEP_SURFACES) {
      for (let i = 0; i < STEP_VARIANTS; i++) {
        const file = readFileSync(`public/sounds/step-${surface}-${i}.wav`);
        const samples = new Int16Array(new Uint8Array(file.subarray(44)).buffer);
        const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        expect(peak).toBeLessThan(32767);
        expect(samples.findIndex((v) => Math.abs(v) > peak * 0.1) / 44100).toBeLessThan(0.01);
      }
    }
  });

  it('is quieter for a far person, and lighter and higher for a child', () => {
    const adult = stepTone({ surface: 'metal', distance: 0, height: 1.78, pan: 0 });
    const far = stepTone({ surface: 'metal', distance: 20, height: 1.78, pan: 0 });
    const child = stepTone({ surface: 'metal', distance: 0, height: 1.2, pan: 0 });
    expect(adult).toEqual({ level: 1, speed: 1 });
    expect(far.level).toBeLessThan(0.5);
    expect(child.level).toBeLessThan(1);
    expect(child.speed).toBeGreaterThan(1);
  });
});

describe('jetpack sound', () => {
  it('comes through the suit in a vacuum, and needs air outside', () => {
    const jets = { phase: 'surface', density: 0, jets: 0.5 } as const;
    expect(mix({ ...jets, view: 'first-person' }).engine).toBeGreaterThan(0.1);
    expect(mix({ ...jets, view: 'third-person' }).engine).toBe(0);
    expect(mix({ ...jets, view: 'third-person', density: 1.225 }).engine).toBeGreaterThan(0.1);
  });
});
