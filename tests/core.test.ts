import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { SITES, siteFrame } from '../src/core/sites';
import { nextMorning } from '../src/core/startTime';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

test('a new game starts in the morning at the launch site in each season', () => {
  const site = SITES.earth!;
  for (let day = 0; day < 365; day += 30) {
    const from = 8.5e8 + day * 86400;
    const time = nextMorning(site, BODIES.earth, ephemeris, from);
    const { origin, orientation } = siteFrame(site, BODIES.earth, ephemeris, time);
    const height = new Vector3(0, 1, 0).applyQuaternion(orientation).dot(origin.normalize().negate());
    expect(time - from).toBeLessThan(2 * 86400);
    expect(height).toBeGreaterThan(0.49);
    expect(height).toBeLessThan(0.53);
  }
});

test('the morning on Mercury arrives, although a solar day is 176 days', () => {
  const site = SITES.mercury!;
  for (const day of [0, 50, 110]) {
    const from = 8.5e8 + day * 86400;
    const time = nextMorning(site, BODIES.mercury, ephemeris, from);
    const { origin, orientation } = siteFrame(site, BODIES.mercury, ephemeris, time);
    const height = new Vector3(0, 1, 0).applyQuaternion(orientation).dot(origin.normalize().negate());
    expect(time).toBeGreaterThan(from);
    expect(height).toBeGreaterThan(0.49);
    expect(height).toBeLessThan(0.53);
  }
});
