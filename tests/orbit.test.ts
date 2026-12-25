import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/space/bodies';
import { orbitOf, orbitPath, orbitPeriod, orbitStatus, sinkTitle, timeToReach, willReach } from '../src/view/orbit';

const { mu, radius: R } = BODIES.earth;
const limits = { radius: R, air: R + 140e3, influence: 9.2e8 };
const start = (height: number, factor: number, climb = 0) => {
  const r = R + height;
  return orbitOf(new Vector3(r, 0, 0), new Vector3(climb, 0, -factor * Math.sqrt(mu / r)), mu);
};

/** The time in s until a simulated ship without engines falls to the surface. */
function fall(position: Vector3, velocity: Vector3): number {
  const pull = () => position.clone().multiplyScalar(-mu / position.length() ** 3);
  let t = 0;
  for (; position.length() > R && t < 1e5; t += 0.5) {
    velocity.addScaledVector(pull(), 0.25);
    position.addScaledVector(velocity, 0.5);
    velocity.addScaledVector(pull(), 0.25);
  }
  return t;
}

describe('orbit', () => {
  it('finds the lowest and the highest point', () => {
    const circle = start(200e3, 1);
    expect(circle.lowest / 1e3).toBeCloseTo(6571, 0);
    expect(circle.highest / 1e3).toBeCloseTo(6571, 0);
    const wide = start(200e3, 1.2);
    expect(wide.lowest / 1e3).toBeCloseTo(6571, 0);
    expect(wide.highest).toBeGreaterThan(2 * R);
    expect(wide.angle).toBeCloseTo(0);
    expect(start(200e3, 1.5).highest).toBe(Infinity);
  });

  it('gives the time of one turn', () => {
    expect(orbitPeriod(start(408e3, 1)) / 60).toBeCloseTo(92.6, 0);
    expect(orbitPeriod(start(200e3, 1.2))).toBeGreaterThan(2 * orbitPeriod(start(200e3, 1)));
    expect(orbitPeriod(start(200e3, 1.5))).toBe(Infinity);
  });

  it('gives the status of the orbit', () => {
    expect(orbitStatus(start(200e3, 1), limits, false)).toBe('stable');
    expect(orbitStatus(start(200e3, 0.9), limits, false)).toBe('impact');
    expect(orbitStatus(start(200e3, 0.997), limits, false)).toBe('air');
    expect(orbitStatus(start(200e3, 1.5), limits, false)).toBe('leaving');
    expect(orbitStatus(start(200e3, 0.2, 14000), limits, false)).toBe('leaving');
    expect(orbitStatus(start(200e3, 0.2, -14000), limits, false)).toBe('impact');
    expect(orbitStatus(start(200e3, 0.9), limits, true)).toBe('guided');
  });

  it('never gives an impact at a body without a solid surface', () => {
    for (const body of Object.values(BODIES).filter((b) => !b.hasSolidSurface)) {
      const r = body.radius * 1.1;
      const orbit = orbitOf(new Vector3(r, 0, 0), new Vector3(0, 0, -0.5 * Math.sqrt(body.mu / r)), body.mu);
      const status = orbitStatus(orbit, { radius: body.radius, air: body.radius, influence: Infinity, solid: false }, false);
      expect(status).toBe('air');
      expect(sinkTitle(body, orbit, status)).toBe(body.kind === 'star' ? 'Falls into the Sun' : 'Enters clouds');
    }
    expect(sinkTitle(BODIES.earth, start(200e3, 0.9), 'impact')).toBeNull();
    expect(sinkTitle(BODIES.jupiter, orbitOf(new Vector3(8e7, 0, 0), new Vector3(0, 0, -4e4), BODIES.jupiter.mu), 'air')).toBeNull();
  });

  it.each([[200e3, 0.9, 0], [200e3, 0.9, 900], [2e7, 0.2, -500], [2e7, 0.1, -9000], [3e6, 0, 0]])('predicts the impact from %d m', (height, factor, climb) => {
    const r = R + height;
    const position = new Vector3(r, 0, 0);
    const velocity = new Vector3(climb, 0, -factor * Math.sqrt(mu / r));
    const time = timeToReach(orbitOf(position, velocity, mu), R)!;
    expect(Math.abs(time - fall(position, velocity))).toBeLessThan(3 + time * 0.002);
  });

  it('draws only the part between the ground and the limit', () => {
    for (const orbit of [start(200e3, 1), start(200e3, 0.9, 500), start(200e3, 1.5), start(2e7, 0.1, -9000), start(200e3, 1.35)]) {
      const path = orbitPath(orbit, R, 6 * R);
      expect(path.length).toBeGreaterThan(100);
      for (const p of path) {
        expect(Math.hypot(p.x, p.y)).toBeGreaterThan(R * 0.999);
        expect(Math.hypot(p.x, p.y)).toBeLessThan(6 * R * 1.001);
      }
    }
    expect(willReach(start(200e3, 1), R)).toBe(false);
  });
});
