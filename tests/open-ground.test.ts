import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { groundFrame, siteFrame, SITES } from '../src/core/sites';
import type { BodyId } from '../src/core/types';
import { mercuryRelief } from '../src/people/mercury-terrain';
import { venusRelief } from '../src/people/venus-terrain';
import { marsRelief } from '../src/people/mars-terrain';
import { buildLayer, sampleLayer } from '../src/people/moon-field';
import { RockField } from '../src/people/rock-field';
import { TerrainGrid } from '../src/people/terrain-grid';
import { createTerrain, earthRelief, GROUND_STEP, nextCenter } from '../src/people/terrain-height';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

const TIME = 8.2e8;

describe('frame of the ground', () => {
  const { radius } = BODIES.moon;
  const site = SITES.moon!;
  const worldAt = (cx: number, cz: number, x: number, z: number) => {
    const { origin, orientation } = groundFrame(site, BODIES.moon, ephemeris, TIME, cx, cz);
    const y = -((x - cx) ** 2 + (z - cz) ** 2) / (2 * radius);
    return new Vector3(x, y, z).applyQuaternion(orientation).add(origin);
  };

  it('is the site frame at the site', () => {
    const home = siteFrame(site, BODIES.moon, ephemeris, TIME);
    const frame = groundFrame(site, BODIES.moon, ephemeris, TIME, 0, 0);
    expect(frame.origin.distanceTo(home.origin)).toBe(0);
    expect(frame.velocity.distanceTo(home.velocity)).toBe(0);
  });

  it('is level at each distance, and turns with the body', () => {
    const middle = ephemeris.position('moon', TIME, new Vector3());
    for (const [x, z] of [[300, 0], [20000, -45000], [-300000, 100000]] as const) {
      const { center, orientation, velocity } = groundFrame(site, BODIES.moon, ephemeris, TIME, x, z);
      const up = center.clone().sub(middle);
      expect(up.length()).toBeCloseTo(radius, 2);
      expect(up.normalize().angleTo(new Vector3(0, 1, 0).applyQuaternion(orientation))).toBeLessThan(1e-6);
      const later = groundFrame(site, BODIES.moon, ephemeris, TIME + 1, x, z).center;
      expect(later.sub(center).distanceTo(velocity)).toBeLessThan(0.02);
    }
  });

  it('keeps a person at the same place when the center changes', () => {
    for (const [x, z] of [[0, 0], [5000, 3000], [-100000, 20000]] as const) {
      const jump = worldAt(x, z, x + 210, z + 40).distanceTo(worldAt(x + GROUND_STEP, z, x + 210, z + 40));
      expect(jump).toBeLessThan(0.05);
    }
  });

  it('has the ship at the correct distance after a long drive', () => {
    const far = worldAt(-40000, 0, -40000, 0);
    const angle = far.clone().sub(ephemeris.position('moon', TIME, new Vector3())).angleTo(siteFrame(site, BODIES.moon, ephemeris, TIME).origin.sub(ephemeris.position('moon', TIME, new Vector3())));
    expect(angle * radius).toBeCloseTo(40000, 0);
  });
});

describe('ground that moves with the player', () => {
  it('changes its center in whole steps, and not at each small movement', () => {
    const start = { x: 0, z: 0 };
    expect(nextCenter(start, 200, -200)).toBe(start);
    expect(nextCenter(start, 230, 0)).toEqual({ x: GROUND_STEP, z: 0 });
    expect(nextCenter({ x: GROUND_STEP, z: 0 }, 80, 0)).not.toEqual({ x: 0, z: 0 });
    expect(nextCenter(start, -1e6, 0).x % GROUND_STEP).toBeCloseTo(0);
  });

  it.each([['mars', marsRelief], ['mercury', mercuryRelief], ['venus', venusRelief], ['earth', earthRelief]] as const)('has no step in the height on %s when the center changes', (body, relief) => {
    const terrain = createTerrain(SITES[body as BodyId]!, BODIES[body as BodyId].radius, relief);
    const grid = new TerrainGrid(terrain, 224);
    const from = { x: -30 * GROUND_STEP, z: 9 * GROUND_STEP };
    grid.jump(from);
    const center = { x: from.x - GROUND_STEP, z: from.z };
    const places = Array.from({ length: 60 }, (_, i) => [from.x - 200 + Math.cos(i) * i * 3, from.z + Math.sin(i) * i * 3] as const);
    const level = (x: number, z: number) => grid.height(x, z) + terrain.curve(x - grid.center.x, z - grid.center.z);
    const before = places.map(([x, z]) => level(x, z));
    grid.move(center);
    while (!grid.work(50));
    grid.commit();
    expect(grid.center).toBe(center);
    places.forEach(([x, z], i) => expect(Math.abs(level(x, z) - before[i]!)).toBeLessThan(0.45));
    const steps: number[] = [];
    let last = places.map(([x, z]) => level(x, z));
    for (let i = 0; i < 100; i++) {
      grid.advance(1 / 60);
      const now = places.map(([x, z]) => level(x, z));
      steps.push(Math.max(...now.map((h, n) => Math.abs(h - last[n]!))));
      last = now;
    }
    expect(Math.max(...steps)).toBeLessThan(0.02);
    expect(grid.blend).toBe(1);
  });

  it('has the same Moon hills and craters for each center', () => {
    const a = buildLayer(256, 1, 600, { x: 0, z: 0 });
    const b = buildLayer(256, 1, 600, { x: 96, z: -64 });
    for (let x = -10; x < 110; x += 7) {
      for (let z = -120; z < 50; z += 7) {
        expect(sampleLayer(b, b.heights, x, z)).toBeCloseTo(sampleLayer(a, a.heights, x, z), 5);
        expect(sampleLayer(b, b.albedo, x, z)).toBeCloseTo(sampleLayer(a, a.albedo, x, z), 5);
      }
    }
  });

  it('has hills on the Moon far from the site', () => {
    const { heights } = buildLayer(256, 9, 600, { x: 400 * GROUND_STEP, z: -900 * GROUND_STEP });
    expect(heights.reduce((a, b) => Math.max(a, b)) - heights.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(20);
  });
});

describe('rocks in groups', () => {
  it('replaces the rocks of one group only', () => {
    const field = new RockField();
    field.set('a', [{ x: -250000, z: 4, r: 2, top: 1 }]);
    field.set('b', [{ x: -250003, z: 4, r: 2, top: 1 }]);
    expect(field.solid(-250000, 4)).toHaveLength(2);
    field.set('a', []);
    expect(field.solid(-250000, 4)).toHaveLength(1);
  });
});
