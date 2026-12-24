import { Vector3 } from 'three';
import { siteFrame, type Site } from './sites';
import type { BodyData, Ephemeris } from './types';

const STEP = 300;
const MORNING_SUN_HEIGHT = Math.sin((30 * Math.PI) / 180);

/** Returns the first time at or after `from` when the Sun is 30° high and rises at the site. Returns `from` if this does not occur within 200 days, which is longer than each solar day. */
export function nextMorning(site: Site, body: BodyData, ephemeris: Ephemeris, from: number): number {
  const sunHeight = (time: number) => {
    const { origin, orientation } = siteFrame(site, body, ephemeris, time);
    return new Vector3(0, 1, 0).applyQuaternion(orientation).dot(origin.normalize().negate());
  };
  let before = sunHeight(from);
  for (let time = from + STEP; time < from + 200 * 86400; time += STEP) {
    const height = sunHeight(time);
    if (before < MORNING_SUN_HEIGHT && height >= MORNING_SUN_HEIGHT) return time;
    before = height;
  }
  return from;
}
