import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/space/bodies';
import { cloudLight, directLight, seenLight } from '../src/space/cloud-light';

const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const;
/** The altitude in m at a pressure in bar. */
const at = (id: (typeof GIANTS)[number], bar: number) => -Math.log(bar) * BODIES[id].atmosphere!.scaleHeight;
const lightAt = (id: (typeof GIANTS)[number], bar: number) => cloudLight(BODIES[id], at(id, bar));

describe('light in the clouds of the giant planets', () => {
  it.each(GIANTS)('%s has full light above 1 bar, and less light at each depth below', (id) => {
    expect(cloudLight(BODIES[id], 1000)).toEqual([1, 1, 1]);
    let before = [1, 1, 1];
    for (const bar of [1.01, 1.5, 3, 5, 10, 30, 60, 70]) {
      const light = lightAt(id, bar);
      light.forEach((v, c) => {
        expect(v).toBeLessThan(before[c]!);
        expect(v).toBeGreaterThan(0);
      });
      before = light;
    }
  });

  it('agrees with a calculation at each wavelength of the methane table', () => {
    for (const [id, green] of [['jupiter', 0.083], ['saturn', 0.019], ['uranus', 0.0044], ['neptune', 0.013]] as const) {
      expect(lightAt(id, 60)[1] / green).toBeGreaterThan(0.75);
      expect(lightAt(id, 60)[1] / green).toBeLessThan(1.25);
    }
  });

  it('becomes blue on Uranus and Neptune, because methane absorbs red light', () => {
    for (const id of ['uranus', 'neptune'] as const) {
      const [r, g, b] = lightAt(id, 60);
      expect(b).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(2 * r);
    }
  });

  it('has no shadows below the clouds', () => {
    const { scaleHeight } = BODIES.jupiter.atmosphere!;
    expect(directLight(1000, scaleHeight)).toBe(1);
    expect(directLight(at('jupiter', 5), scaleHeight)).toBeLessThan(1e-6);
  });

  it('looks brighter to eyes that are used to the dark, with the same color', () => {
    const light = lightAt('uranus', 60);
    const seen = seenLight(light);
    expect(seen[1]).toBeGreaterThan(5 * light[1]);
    expect(seen[1]).toBeLessThan(0.5);
    expect(seen[2] / seen[0]).toBeCloseTo(light[2] / light[0]);
  });
});
