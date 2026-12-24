import { describe, expect, it } from 'vitest';
import { AIR, createAirTables } from '../src/space/air';
import { discVisibility } from '../src/core/discVisibility';

describe('sunlight', () => {
  const tables = createAirTables(AIR);

  it('gets redder and weaker toward the horizon', () => {
    const ground = AIR.ground + 0.01;
    const noon = tables.transmittance(ground, 1, [0, 0, 0]);
    const low = tables.transmittance(ground, 0.05, [0, 0, 0]);
    expect(noon[0]!).toBeGreaterThan(0.9);
    expect(low[0]!).toBeGreaterThan(low[2]! * 2);
    expect(low[0]!).toBeLessThan(noon[0]!);
  });

  it('is zero when the planet hides the Sun', () => {
    expect(Math.max(...tables.transmittance(AIR.ground + 0.01, -0.1, [0, 0, 0]))).toBe(0);
    expect(tables.transmittance(AIR.ground + 1000, 1, [0, 0, 0])).toEqual([1, 1, 1]);
  });

  it('covers the Sun disc by the separation of the discs', () => {
    expect(discVisibility(0, 0.01, 0.005)).toBe(0);
    expect(discVisibility(0.1, 0.01, 0.005)).toBe(1);
    expect(discVisibility(0, 0.0025, 0.005)).toBeCloseTo(0.75);
  });
});
