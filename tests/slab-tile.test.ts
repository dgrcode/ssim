import { describe, expect, it } from 'vitest';
import { slabPixels } from '../src/people/slab-tile';

describe('slab tile of Venus', () => {
  const size = 256;
  const pixels = slabPixels(size);
  const column = (x: number, channel: number) => Array.from({ length: size }, (_, y) => pixels[(y * size + x) * 2 + channel]!);
  const difference = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length;

  it('repeats without a seam', () => {
    for (const channel of [0, 1]) {
      const inside = difference(column(100, channel), column(101, channel));
      expect(difference(column(size - 1, channel), column(0, channel))).toBeLessThan(inside * 1.6);
    }
  });

  it('has cracks on a small part of the ground, and a grain with a mean of one half', () => {
    const cracks = Array.from({ length: size * size }, (_, i) => pixels[i * 2]!).filter((d) => d < 0.07).length / size ** 2;
    expect(cracks).toBeGreaterThan(0.05);
    expect(cracks).toBeLessThan(0.4);
    const mean = Array.from({ length: size * size }, (_, i) => pixels[i * 2 + 1]!).reduce((a, b) => a + b) / size ** 2;
    expect(mean).toBeCloseTo(0.5, 1);
  });
});
