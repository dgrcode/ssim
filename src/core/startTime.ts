import { Vector3 } from 'three';
import { siteFrame, type Site } from './sites';
import type { BodyData, Ephemeris } from './types';

const STEP = 300;
/** The step after two days, for a body that turns slowly. A solar day can be many months. */
const LONG_STEP = 6 * 3600;
const MORNING_SUN_HEIGHT = Math.sin((30 * Math.PI) / 180);

/** Returns the first time at or after `from` when the Sun is 30° high and rises at the site. Returns `from` if this does not occur within 400 days. */
export function nextMorning(site: Site, body: BodyData, ephemeris: Ephemeris, from: number): number {
  const sunHeight = (time: number) => {
    const { origin, orientation } = siteFrame(site, body, ephemeris, time);
    return new Vector3(0, 1, 0).applyQuaternion(orientation).dot(origin.normalize().negate());
  };
  let before = sunHeight(from);
  let last = from;
  while (last < from + 400 * 86400) {
    const time = last + (last < from + 2 * 86400 - STEP ? STEP : LONG_STEP);
    const height = sunHeight(time);
    if (before < MORNING_SUN_HEIGHT && height >= MORNING_SUN_HEIGHT) {
      let exact = last + STEP;
      while (exact < time && sunHeight(exact) < MORNING_SUN_HEIGHT) exact += STEP;
      return exact;
    }
    before = height;
    last = time;
  }
  return from;
}
