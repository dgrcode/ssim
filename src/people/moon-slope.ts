import { DataUtils } from 'three';

/** Four half floats for each texel of a square height map: the slope to the east, the slope to the south, `third`, and 1. */
export function slopeData(heights: Float32Array, size: number, cell: number, third: Float32Array, repeat: boolean): Uint16Array<ArrayBuffer> {
  const data = new Uint16Array(size * size * 4);
  const one = DataUtils.toHalfFloat(1);
  const index = repeat ? (v: number) => (v + size) % size : (v: number) => Math.min(size - 1, Math.max(0, v));
  for (let j = 0; j < size; j++) {
    const up = index(j - 1) * size;
    const down = index(j + 1) * size;
    for (let i = 0; i < size; i++) {
      const n = j * size + i;
      data[n * 4] = DataUtils.toHalfFloat((heights[j * size + index(i + 1)]! - heights[j * size + index(i - 1)]!) / (2 * cell));
      data[n * 4 + 1] = DataUtils.toHalfFloat((heights[down + i]! - heights[up + i]!) / (2 * cell));
      data[n * 4 + 2] = DataUtils.toHalfFloat(third[n]!);
      data[n * 4 + 3] = one;
    }
  }
  return data;
}
