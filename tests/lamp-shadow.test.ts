import { Vector3 } from 'three';
import type { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { setLamps, type Lamp } from '../src/core/lamps';
import { fillHorizon, HeightCache, headlightShadow, HORIZON } from '../src/core/lampShadow';
import { headlightPower, headlightShadows } from '../src/people/surface';

const lamp = (shadow?: number): Lamp => ({ position: new Vector3(), direction: new Vector3(0, 0, -1), power: 1, reach: 10, ...(shadow !== undefined && { shadow }) });

/** The largest slope before a texel and the height at the texel, on the ray straight ahead. */
function ahead(height: (x: number, z: number) => number) {
  const data = new Float32Array(HORIZON.rays * HORIZON.samples * 2);
  fillHorizon(data, { x: 0, y: 1, z: 0 }, 0, height);
  const ratio = (HORIZON.far / HORIZON.near) ** (1 / (HORIZON.samples - 1));
  return Array.from({ length: HORIZON.samples }, (_, k) => {
    const distance = HORIZON.near * ratio ** k;
    return { distance, shadowed: data[k * HORIZON.rays * 2 + 1]! / distance < data[k * HORIZON.rays * 2]! - 0.03 / distance };
  });
}

describe('horizon of the headlights', () => {
  it('has no shadows on flat ground', () => {
    expect(ahead(() => 0).filter((t) => t.shadowed)).toEqual([]);
  });

  it('puts a shadow behind a ridge and not before it', () => {
    const texels = ahead((_, z) => (z >= 10 && z <= 13 ? 1.5 : 0));
    expect(texels.filter((t) => t.distance < 10 && t.shadowed)).toEqual([]);
    expect(texels.filter((t) => t.distance > 16).every((t) => t.shadowed)).toBe(true);
  });

  it('keeps the heights of the ground until it is cleared', () => {
    const cache = new HeightCache();
    let calls = 0;
    cache.use((x, z) => (calls++, x + 2 * z));
    expect(cache.height(3.25, -7.75)).toBeCloseTo(3.25 - 15.5);
    cache.height(3.25, -7.75);
    expect(calls).toBe(4);
    cache.clear();
    cache.height(3.25, -7.75);
    expect(calls).toBe(8);
  });
});

describe('shadows of the headlights', () => {
  it('are off in daylight, on foot and on the quad', () => {
    for (const driving of [true, false]) expect(headlightShadows(headlightPower(false, driving, true), 0)).toBe(0);
  });

  it('are full in the dark on the quad, and after the captain got off near it', () => {
    expect(headlightShadows(headlightPower(true, true, false), 0)).toBe(1);
    expect(headlightShadows(headlightPower(true, false, true), 5)).toBe(1);
    expect(headlightShadows(headlightPower(true, false, false), 5)).toBe(0);
    expect(headlightShadows(headlightPower(true, false, true), 500)).toBe(0);
  });

  it('apply only to a lamp that asks for them, so the helmet lamps have none', () => {
    setLamps([lamp(), lamp()]);
    expect(headlightShadow.weight.value).toBe(0);
    setLamps([lamp(1), lamp()]);
    expect(headlightShadow.weight.value).toBe(1);
    setLamps([]);
    expect(headlightShadow.weight.value).toBe(0);
  });

  it('draw no depth map while they are off', () => {
    const renderer = new Proxy({}, { get: () => { throw new Error('the map was drawn'); } });
    headlightShadow.ground = {} as never;
    setLamps([lamp()]);
    expect(() => headlightShadow.render({ renderer, scene: {} } as unknown as NodeFrame)).not.toThrow();
    headlightShadow.ground = null;
  });
});
