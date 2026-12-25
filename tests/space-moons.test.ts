import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dateToGameTime } from '../src/core/state';
import type { BodyId } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { MOTIONS } from '../src/space/motion-data';

const DEG = Math.PI / 180;
const DAY = 86400;
const TIMES = ['2026-12-23T18:00:00Z', '2031-07-01T06:00:00Z'].map((iso) => dateToGameTime(new Date(iso)));
const position = (id: BodyId, t: number) => ephemeris.position(id, t, new Vector3());
const relative = (id: BodyId, t: number) => position(id, t).sub(position(BODIES[id].parent!, t));

/** JPL Horizons at `TIMES`, J2000 ecliptic, in km, relative to the center of the parent. */
const HORIZONS = {
  phobos: [[-5418.05663, 7067.34326, 2958.6415], [2204.45966, -9029.73547, -1519.90658]],
  deimos: [[517.145067, -23391.7086, -1744.61247], [13393.3748, 18576.6334, -5078.58579]],
  io: [[-381311.08, -181593.808, -12070.1503], [-418712.465, -32657.1843, -7205.59638]],
  europa: [[87551.9794, 661602.092, 21510.3359], [664003.039, 27347.101, 9294.70798]],
  ganymede: [[397098.596, -991515.413, -32089.7325], [-1071404.15, -22010.8811, -17485.996]],
  callisto: [[-1364385.35, -1312494.66, -59459.9744], [-1879707.94, -249184.216, -32929.2077]],
  mimas: [[166111.095, -77252.0998, 26504.8307], [-41318.1239, 166645.381, -79268.729]],
  enceladus: [[168748.4, -154524.689, 64629.2756], [-214408.513, 98048.4238, -30601.0772]],
  tethys: [[-126949.104, 238443.114, -117806.193], [-217715.627, -168798.309, 104501.369]],
  dione: [[374170.858, -49060.2831, -10424.8625], [367088.851, 60179.6583, -67209.389]],
  rhea: [[-345713.881, -337475.979, 211246.97], [524011.622, -42413.9197, -29403.2652]],
  titan: [[-572069.949, 1003161.08, -460334.279], [515812.7, -984772.324, 455593.519]],
  iapetus: [[1128765.34, -3318999.51, 535995.464], [-2720789.53, -2195675.54, 1047835.78]],
  miranda: [[-55711.2737, 284.763763, -117423.203], [126570.096, -27723.7186, -5143.54499]],
  ariel: [[-185949.896, 37717.0303, -21205.2121], [-108062.67, 1797.42849, -157234.325]],
  umbriel: [[84413.956, 16437.1819, 251022.151], [233962.892, -66059.2003, -109142.321]],
  titania: [[388918.489, -108054.903, -163821.157], [-246286.339, 102107.398, 345645.545]],
  oberon: [[-286515.872, -9765.07444, -507972.177], [508864.16, -72053.0794, 273673.361]],
  triton: [[-15881.0268, -269913.03, -229738.071], [234858.3, -63642.2328, -258202.302]],
  charon: [[14277.1023, 12531.7962, -4795.71983], [-10845.1762, -15315.4516, -5651.08878]],
  pluto: [[3020114620.0, -4380313580.0, -404778129.0], [3652947990.0, -4078041660.0, -620223807.0]],
} as const;

const fromHorizons = ([x, y, z]: readonly [number, number, number]) => new Vector3(x, z, -y).multiplyScalar(1000);
const MOONS = Object.keys(HORIZONS).filter((id) => id !== 'pluto') as Exclude<keyof typeof HORIZONS, 'pluto'>[];

describe('moons', () => {
  it('lists each body that has a parent other than the Sun', () => {
    const moons = Object.values(BODIES).filter(({ kind, id }) => kind === 'moon' && id !== 'moon').map(({ id }) => id);
    expect([...MOONS].sort()).toEqual(moons.sort());
    for (const id of MOONS) expect(MOTIONS[id]).toMatchObject({ kind: 'orbit', parent: BODIES[id].parent });
  });

  it.each(MOONS)('%s agrees with JPL Horizons', (id) => {
    TIMES.forEach((t, i) => {
      const expected = fromHorizons(HORIZONS[id][i]!);
      const actual = relative(id, t);
      expect(actual.angleTo(expected) / DEG).toBeLessThan(0.6);
      expect(Math.abs(actual.length() / expected.length() - 1)).toBeLessThan(0.004);
    });
  });

  it('has Pluto near its place from JPL Horizons', () => {
    TIMES.forEach((t, i) => {
      const expected = fromHorizons(HORIZONS.pluto[i]!);
      const actual = position('pluto', t);
      expect(actual.angleTo(expected) / DEG).toBeLessThan(0.1);
      expect(Math.abs(actual.length() / expected.length() - 1)).toBeLessThan(0.003);
    });
  });

  it('puts the barycenter of Pluto and Charon outside Pluto', () => {
    const { pluto, charon } = BODIES;
    const offset = relative('charon', TIMES[0]!).length() * charon.mu / (pluto.mu + charon.mu);
    expect(offset).toBeGreaterThan(pluto.radius);
  });

  it.each(MOONS)('%s turns the same side to its parent', (id) => {
    for (let day = 0; day < 3000; day += 7.31) {
      const t = TIMES[0]! + day * DAY;
      const parent = relative(id, t).negate().applyQuaternion(ephemeris.orientation(id, t, new Quaternion()).invert()).normalize();
      expect(Math.acos(parent.x) / DEG).toBeLessThan(12);
    }
  });

  it('keeps Pluto turned to Charon', () => {
    for (let day = 0; day < 40; day += 0.7) {
      const t = TIMES[0]! + day * DAY;
      const charon = relative('charon', t).applyQuaternion(ephemeris.orientation('pluto', t, new Quaternion()).invert()).normalize();
      expect(Math.acos(charon.x) / DEG).toBeLessThan(2);
    }
  });

  it('moves Triton backwards', () => {
    const t = TIMES[0]!;
    const turn = ephemeris.orientation('neptune', t + 60, new Quaternion()).multiply(ephemeris.orientation('neptune', t, new Quaternion()).invert());
    const spin = new Vector3(turn.x, turn.y, turn.z).multiplyScalar(Math.sign(turn.w));
    const orbit = relative('triton', t).cross(relative('triton', t + 60).sub(relative('triton', t)));
    expect(spin.angleTo(orbit) / DEG).toBeGreaterThan(90);
  });

  it.each(['phobos', 'mimas', 'io', 'charon'] as const)('gives the velocity of %s with a step of 20 s', (id) => {
    const t = TIMES[0]!;
    const velocity = ephemeris.velocity(id, t, new Vector3());
    const exact = position(id, t + 0.5).sub(position(id, t - 0.5));
    expect(velocity.distanceTo(exact)).toBeLessThan(0.05);
  });
});
