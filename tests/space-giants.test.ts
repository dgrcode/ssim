import { CLOUD_BANKS } from '../src/space/cloud-banks';
import { DETAIL_PERIOD } from '../src/space/globe';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dateToGameTime } from '../src/core/state';
import type { BodyId } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

const DEG = Math.PI / 180;
const time = dateToGameTime(new Date('2026-12-23T18:00:00Z'));

/** JPL Horizons, heliocentric, J2000 ecliptic, in km, at 2026-12-23 18:00 UTC. */
const HORIZONS = {
  jupiter: [-5.907649783667885e8, 5.361319558138705e8, 1.099052130914271e7],
  saturn: [1.366465118150072e9, 3.324162198319352e8, -6.018292555900049e7],
  uranus: [1.291625498750957e9, 2.603276561433135e9, -7.078809326327920e6],
  neptune: [4.461320091819371e9, 2.459449917605510e8, -1.078753210315016e8],
} as const;

/** The tilt of the spin axis to the orbit in degrees, and the sidereal day in hours. */
const SPIN = { jupiter: [3.13, 9.925], saturn: [26.73, 10.656], uranus: [97.77, 17.24], neptune: [28.32, 15.97] } as const;

const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const satisfies readonly BodyId[];

describe('giant planets', () => {
  it.each(GIANTS)('%s agrees with JPL Horizons', (id) => {
    const [x, y, z] = HORIZONS[id];
    const expected = new Vector3(x, z, -y).multiplyScalar(1000);
    const actual = ephemeris.position(id, time, new Vector3());
    expect(actual.angleTo(expected) / DEG).toBeLessThan(0.2);
    expect(Math.abs(actual.length() / expected.length() - 1)).toBeLessThan(0.002);
  });

  it.each(GIANTS)('%s has its known axial tilt and day', (id) => {
    const [tilt, hours] = SPIN[id];
    const turn = ephemeris.orientation(id, time + 60, new Quaternion())
      .multiply(ephemeris.orientation(id, time, new Quaternion()).invert());
    const spin = new Vector3(turn.x, turn.y, turn.z).multiplyScalar(Math.sign(turn.w));
    const angle = 2 * Math.asin(spin.length());
    const orbit = ephemeris.position(id, time, new Vector3()).cross(ephemeris.velocity(id, time, new Vector3()));
    expect(spin.angleTo(orbit) / DEG).toBeCloseTo(tilt, 0);
    expect((2 * Math.PI * 60) / angle / 3600).toBeCloseTo(hours, 1);
  });

  it('has no solid surface and a pressure of 1 bar at the radius', () => {
    for (const id of GIANTS) {
      expect(BODIES[id].hasSolidSurface).toBe(false);
      expect(BODIES[id].atmosphere!.surfacePressure).toBe(1e5);
    }
  });
});

describe('cloud banks', () => {
  it('repeat with the detail offset, and draw the far bank first', () => {
    for (const { period } of CLOUD_BANKS) expect((DETAIL_PERIOD / period) % 1).toBe(0);
    expect(CLOUD_BANKS.map((bank) => bank.distance)).toEqual(CLOUD_BANKS.map((bank) => bank.distance).sort((a, b) => b - a));
  });
});
