import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { MOON_IDS, MOON_LOOKS } from '../src/core/moons';
import { createWalker, JUMP_SPEED, quadGravity, stepWalker, walkGravity } from '../src/people/physics';
import { smallExtent, smallRelief, smallSurface } from '../src/people/small-surface';
import { SOILS } from '../src/people/soils';
import { STRUCTURES } from '../src/people/surface';
import { BODIES } from '../src/space/bodies';

const gravityOf = (body: (typeof MOON_IDS)[number]) => BODIES[body].mu / BODIES[body].radius ** 2;

describe('the ground of the moons and of Pluto', () => {
  it.each(MOON_IDS)('%s: a flat site, ground that is never low, and a walker who comes down', (body) => {
    const relief = smallRelief(body);
    let highest = 0;
    for (let x = -2000; x <= 2000; x += 47) {
      for (let z = -2000; z <= 2000; z += 53) {
        const height = relief(x, z);
        expect(height).toBeGreaterThanOrEqual(0);
        highest = Math.max(highest, height);
        if (Math.hypot(x, z) < 40) expect(height).toBe(0);
      }
    }
    expect(highest).toBeGreaterThan(3);
    for (const { x, z, r } of STRUCTURES[body]!) expect(relief(x, z), `${x} ${z}`).toBeLessThan(r > 2 ? 1.5 : 1);

    const gravity = walkGravity(gravityOf(body));
    const world = { gravity, ground: () => 0 };
    const walker = createWalker();
    let top = 0;
    let time = 0;
    do {
      stepWalker(walker, { vx: 0, vz: 0, jump: time === 0 }, world, 1 / 60);
      top = Math.max(top, walker.y);
      time += 1 / 60;
    } while (!walker.grounded && time < 60);
    expect(top).toBeLessThan(JUMP_SPEED ** 2 / (2 * 0.5) + 0.1);
    expect(time).toBeLessThan(11);
    expect(SOILS[body]!.drag > 0).toBe(BODIES[body].atmosphere !== null);
  });

  it.each(MOON_IDS)('%s: ground without steps, so that a walker and the quad can go everywhere', (body) => {
    const relief = smallRelief(body);
    let steepest = 0;
    for (const [x, z, dx, dz] of [[-4000, 300, 1, 0], [700, -4000, 0, 1], [-30000, 8000, 0.6, 0.8], [2000, 2000, 0.8, -0.6]] as const) {
      let before = relief(x, z);
      for (let m = 1; m <= 8000; m++) {
        const height = relief(x + dx * m, z + dz * m);
        steepest = Math.max(steepest, Math.abs(height - before));
        before = height;
      }
    }
    expect(steepest).toBeLessThan(2.5);
  });

  it.each(MOON_IDS)('%s: the same ground each time that the player comes back', (body) => {
    const [first, second] = [smallSurface(body), smallSurface(body)];
    const places = [[120, 50], [-30000, 8000], [412345, -98765]] as const;
    const read = (point: ReturnType<typeof smallSurface>, x: number, z: number) => {
      const at = point(x, z);
      return [at.height, at.color.r, at.color.g, at.color.b];
    };
    const earlier = places.map(([x, z]) => read(first, x, z));
    for (const [i, [x, z]] of [...places.entries()].reverse()) expect(read(second, x, z)).toEqual(earlier[i]);
  });

  it.each(MOON_IDS)('%s: a mean color that agrees with the globe at the site', (body) => {
    const point = smallSurface(body);
    const sum = new Color(0, 0, 0);
    let count = 0;
    for (let x = -1000; x <= 1000; x += 23) {
      for (let z = -1000; z <= 1000; z += 23) {
        sum.add(point(x, z).color);
        count++;
      }
    }
    sum.multiplyScalar(1 / count).convertLinearToSRGB();
    for (const [i, value] of [sum.r, sum.g, sum.b].entries()) expect(Math.abs(value * 255 - MOON_LOOKS[body].color[i]!)).toBeLessThan(35);
  });

  it('adds jets only to a weak gravity', () => {
    expect(walkGravity(9.81)).toBe(9.81);
    expect(walkGravity(1.62)).toBe(1.62);
    expect(quadGravity(1.62)).toBe(1.62);
    expect(walkGravity(gravityOf('phobos'))).toBe(0.5);
    expect(quadGravity(gravityOf('phobos'))).toBe(1.3);
  });

  it('keeps the ground smaller than a small body', () => {
    for (const body of MOON_IDS) expect(smallExtent(BODIES[body].radius), body).toBeGreaterThanOrEqual(2500);
    expect(smallExtent(BODIES.phobos.radius)).toBeLessThan(BODIES.phobos.radius / 2);
  });

  /** The heights in m on a square of 18 km around a place, and the part of the ground that is steeper than 30°. */
  function survey(body: 'pluto' | 'europa', cx: number, cz: number) {
    const relief = smallRelief(body);
    const heights: number[] = [];
    let steep = 0;
    for (let x = cx - 9000; x <= cx + 9000; x += 150) {
      for (let z = cz - 9000; z <= cz + 9000; z += 150) {
        const height = relief(x, z);
        heights.push(height);
        if (Math.hypot(relief(x + 10, z) - height, relief(x, z + 10) - height) > 10 * Math.tan(Math.PI / 6)) steep++;
      }
    }
    return { heights, highest: Math.max(...heights), steep: steep / heights.length };
  }

  it('has mountains on Pluto as high as the real ones, with flat ground between them', () => {
    const { heights, highest, steep } = survey('pluto', -30000, 8000);
    expect(highest).toBeGreaterThan(2000);
    expect(highest).toBeLessThan(3500);
    expect(heights.filter((h) => h < 60).length / heights.length).toBeGreaterThan(0.2);
    expect(steep).toBeLessThan(0.45);
  });

  it('has some large ridges on Europa, but not near the base', () => {
    expect(survey('europa', -30000, 8000).highest).toBeGreaterThan(150);
    const relief = smallRelief('europa');
    for (let x = -1400; x <= 1400; x += 40) for (let z = -400; z <= 400; z += 40) expect(relief(x, z)).toBeLessThan(90);
  });
});
