/** The heights and the colors of the ground of the moons, Pluto, and Charon. This file has no graphics code, so a worker can use it. */
import { Color } from 'three';
import type { MoonId } from '../core/moons';
import { smooth, type Surface } from './ground-features';
import { SMALL_GROUNDS, soilColor } from './small-grounds';
import { EXTENT } from './terrain-height';

/** The height in m below which the ground is bent up, so that it stays above zero. */
const SOFT_FLOOR = 2;

/**
 * The relief and the color of the ground of a body. Both come from one calculation of the features,
 * so `paint` at the position of the last call of `relief` costs almost nothing.
 */
export function smallSurface(body: MoonId) {
  const { features, lift } = SMALL_GROUNDS[body];
  const soil = soilColor(body);
  const at: Surface = { x: NaN, z: NaN, d: 0, height: 0, color: new Color(), rubble: 0, grooved: 0 };
  const point = (x: number, z: number): Surface => {
    if (x === at.x && z === at.z) return at;
    at.x = x;
    at.z = z;
    at.d = Math.hypot(x, z);
    at.height = smooth(90, 200, at.d) * 2 + smooth(160, 500, at.d) * 9 + smooth(500, 1500, at.d) * lift;
    at.rubble = 0;
    at.grooved = 0;
    at.color.copy(soil);
    for (const feature of features) feature(at);
    const fade = smooth(40, 90, at.d);
    if (at.height < SOFT_FLOOR) at.height = SOFT_FLOOR * Math.exp((at.height - SOFT_FLOOR) / SOFT_FLOOR);
    at.height *= fade;
    return at;
  };
  return point;
}

/** The height of the ground of a body above its mean radius. It is zero near the site and never below zero. */
export function smallRelief(body: MoonId) {
  const point = smallSurface(body);
  return (x: number, z: number): number => point(x, z).height;
}

/** The radius in m of the ground on a body. A small body has a near horizon, so its ground is smaller. */
export const smallExtent = (radius: number) => Math.min(EXTENT, Math.max(2500, radius * 0.35));
