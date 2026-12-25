import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MOON_IDS } from '../src/core/moons';
import { siteFrame, SITES } from '../src/core/sites';
import { dateToGameTime } from '../src/core/state';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { shineRatio, shownShine, sunBehindParent } from '../src/space/parent-shine';

const DEG = 180 / Math.PI;
const NOW = dateToGameTime(new Date('2026-12-23T00:00:00Z'));

/** The planet of a moon from its site: the width of its disc and its elevation, in degrees. */
function parentAt(id: (typeof MOON_IDS)[number], time: number) {
  const { origin, orientation } = siteFrame(SITES[id]!, BODIES[id], ephemeris, time);
  const to = ephemeris.position(BODIES[id].parent!, time, new Vector3()).sub(origin);
  const up = new Vector3(0, 1, 0).applyQuaternion(orientation);
  return { width: 2 * Math.asin(BODIES[BODIES[id].parent!].radius / to.length()) * DEG, elevation: 90 - to.angleTo(up) * DEG };
}

describe('the planet in the sky of a moon', () => {
  it.each([['io', 19.3], ['mimas', 37.5], ['phobos', 42.4], ['enceladus', 28], ['charon', 7]] as const)('%s: has the real size', (id, width) => {
    expect(parentAt(id, NOW).width).toBeCloseTo(width, -0.2);
  });

  it('is above the horizon of each site at all times', () => {
    for (const id of MOON_IDS) {
      if (!BODIES[id].parent || BODIES[id].parent === 'sun') continue;
      for (let day = 0; day < 40; day += 1.37) expect(parentAt(id, NOW + day * 86400).elevation, `${id} day ${day}`).toBeGreaterThan(10);
    }
  });

  it('hides the Sun from Io once in each orbit, in the season of 2026', () => {
    let darkest = 1;
    let brightest = 0;
    for (let time = NOW; time < NOW + 1.8 * 86400; time += 300) {
      const sun = sunBehindParent(ephemeris, 'io', time);
      darkest = Math.min(darkest, sun);
      brightest = Math.max(brightest, sun);
    }
    expect(darkest).toBe(0);
    expect(brightest).toBe(1);
  });

  it('gives more light at night than the Earth gives to the Moon, and none when it is between the moon and the Sun', () => {
    const earthshine = shineRatio(0.3, BODIES.earth.radius, 3.844e8, 0);
    const jupiter = shineRatio(0.4, BODIES.jupiter.radius, 4.217e8, 0);
    expect(jupiter / earthshine).toBeGreaterThan(100);
    expect(shineRatio(0.4, BODIES.jupiter.radius, 4.217e8, Math.PI)).toBeCloseTo(0, 9);
    // The light stays weak against the sunlight.
    for (const ratio of [jupiter, shineRatio(0.5, BODIES.saturn.radius, 1.855e8, 0), shineRatio(0.17, BODIES.mars.radius, 9.4e6, 0)]) {
      expect(shownShine(ratio)).toBeGreaterThan(ratio);
      expect(shownShine(ratio)).toBeLessThan(0.1);
    }
  });
});
