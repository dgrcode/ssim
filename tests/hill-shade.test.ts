import { describe, expect, it } from 'vitest';
import { curveAll, lightOf } from '../src/people/hill-light';
import { FAR_SHADE_STEP, fillLayer, hasHillShade, shadeRelief, shadeSize } from '../src/people/hill-shade';
import { DataUtils } from 'three';
import { BODIES } from '../src/space/bodies';
import { MOON_IDS } from '../src/core/moons';
import { smallExtent } from '../src/people/small-surface';
import { GROUND_STEP } from '../src/people/terrain-height';
import type { BodyId } from '../src/core/types';

const SHADED = (Object.keys(BODIES) as BodyId[]).filter(hasHillShade);

describe('hill shadows from a formula', () => {
  it('has them on all bodies with a clear view of the Sun, and not below thick clouds', () => {
    expect([...SHADED].sort()).toEqual(['mercury', 'mars', ...MOON_IDS.filter((id) => id !== 'titan')].sort());
  });

  it.each([false, true])('has whole texels in each step of the maps (low quality: %s)', (low) => {
    for (const body of SHADED) {
      const { size, nearCell, farCell } = shadeSize(body, BODIES[body].radius, low);
      expect((GROUND_STEP / nearCell) % 1, body).toBe(0);
      expect((FAR_SHADE_STEP / farCell) % 1, body).toBe(0);
      if (MOON_IDS.includes(body as never)) expect((size * farCell) / 2, body).toBeGreaterThanOrEqual(smallExtent(BODIES[body].radius));
    }
  });

  it('calculates the same map with and without the map before', () => {
    for (const body of ['europa', 'mars', 'mercury'] as const) {
      const relief = shadeRelief(body);
      const first = fillLayer(relief, 600, 128, 18, { x: 0, z: 0 }, null);
      const center = { x: GROUND_STEP, z: -2 * GROUND_STEP };
      let calls = 0;
      const moved = fillLayer((x, z, flat) => (calls++, relief(x, z, flat)), 600, 128, 18, center, first);
      expect(moved.heights).toEqual(fillLayer(relief, 600, 128, 18, center, null).heights);
      expect(calls).toBeLessThan(128 * 128 * 0.4);
    }
  });

  /** The depth in m of the ground below the edge of the shadow, on a plain with a wall of 40 m at x = 0. The Sun is in the west. */
  function depths(sunWidth: number) {
    const size = 256;
    const layer = (cell: number) => fillLayer((x) => (Math.abs(x) <= cell ? 40 : 0), 600, size, cell, { x: 0, z: 0 }, null);
    const flat = Math.hypot(1, 0.5);
    const { near } = lightOf(curveAll(layer(2), layer(18), 1e9), { x: -1 / flat, y: 0.5 / flat, z: 0 }, sunWidth);
    return (x: number) => {
      const n = ((size / 2) * size + size / 2 + x / 2) * 2;
      return { depth: DataUtils.fromHalfFloat(near[n]!), soft: DataUtils.fromHalfFloat(near[n + 1]!) };
    };
  }

  it('puts the shadow on the side away from the Sun, with the correct length', () => {
    const at = depths(0.0093);
    expect(at(40).depth).toBeGreaterThan(15);
    expect(at(70).depth).toBeGreaterThan(0);
    expect(at(100).depth).toBeLessThan(0);
    expect(at(-40).depth).toBeLessThan(0);
  });

  it('has a sharper edge where the Sun is smaller', () => {
    expect(depths(0.0002)(60).soft).toBeLessThan(depths(0.024)(60).soft - 1);
  });
});
