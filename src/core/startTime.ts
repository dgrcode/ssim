import { Vector3 } from 'three';
import { siteFrame, type Site } from './sites';
import type { BodyData, Ephemeris } from './types';

const STEP = 300;
/** The step after two days, for a body that turns slowly. A solar day can be many months. */
const LONG_STEP = 6 * 3600;
const MORNING = 30;

/** Returns the first time at or after `from` when the Sun rises at the site and is `degrees` above the horizon. Returns `from` if this does not occur within 400 days. */
export function nextMorning(site: Site, body: BodyData, ephemeris: Ephemeris, from: number, degrees = MORNING): number {
  const goal = Math.sin((degrees * Math.PI) / 180);
  const sunHeight = (time: number) => {
    const { origin, orientation } = siteFrame(site, body, ephemeris, time);
    return new Vector3(0, 1, 0).applyQuaternion(orientation).dot(origin.normalize().negate());
  };
  let before = sunHeight(from);
  let last = from;
  while (last < from + 400 * 86400) {
    const time = last + (last < from + 2 * 86400 - STEP ? STEP : LONG_STEP);
    const height = sunHeight(time);
    if (before < goal && height >= goal) {
      let exact = last + STEP;
      while (exact < time && sunHeight(exact) < goal) exact += STEP;
      return exact;
    }
    before = height;
    last = time;
  }
  return from;
}
