import { describe, expect, it } from 'vitest';
import { Quad, QUAD_REVERSE, QUAD_SPEED, type QuadCommand, type QuadWorld } from '../src/people/quad';
import { quadGravity } from '../src/people/physics';
import { RockField } from '../src/people/rock-field';
import { STRUCTURES } from '../src/people/surface';
import { SOILS } from '../src/people/soils';
import { mercuryRelief } from '../src/people/mercury-terrain';
import { SITES } from '../src/core/sites';
import { BODIES } from '../src/space/bodies';
import type { BodyId } from '../src/core/types';

const G = 1.62;
const flat: QuadWorld = { gravity: G, ground: () => 0 };
const drive = (over: Partial<QuadCommand> = {}): QuadCommand => ({ drive: 0, steer: 0, brake: false, ...over });

function run(quad: Quad, command: QuadCommand, world: QuadWorld, seconds: number, each: () => void = () => {}) {
  for (let i = 0; i < seconds * 60; i++) {
    quad.update(command, world, 1 / 60);
    each();
  }
}

function parked(world = flat) {
  const quad = new Quad();
  quad.place(0, 0, 0, world);
  return quad;
}

describe('Moon quad', () => {
  it('stands still on flat ground with its wheels at ground level', () => {
    const quad = parked();
    run(quad, drive(), flat, 3);
    expect(quad.position.length()).toBeLessThan(0.02);
    expect(quad.wheels.every((w) => w.grounded)).toBe(true);
  });

  it('does not jump up when it is put on a steep slope in a weak gravity', () => {
    const world: QuadWorld = { gravity: 1.3, ground: (x, z) => Math.max(0, x - 10) * 0.9 + Math.max(0, z - 10) * 0.6 };
    const quad = new Quad();
    for (const yaw of [0, 1.1, 2.6, 4]) {
      quad.place(10, 10, yaw, world);
      for (let i = 0; i < 90; i++) {
        quad.update(drive({ brake: true }), world, 1 / 30);
        expect(quad.position.y - world.ground(quad.position.x, quad.position.z)).toBeLessThan(0.7);
      }
    }
  });

  it('accepts a frame with no duration', () => {
    const quad = parked();
    quad.update(drive({ drive: 1 }), flat, 0);
    run(quad, drive({ drive: 1 }), flat, 1);
    expect(quad.speed).toBeGreaterThan(1);
  });

  it('reaches its top speed forward and a lower speed backward', () => {
    const quad = parked();
    run(quad, drive({ drive: 1 }), flat, 15);
    expect(quad.speed).toBeGreaterThan(QUAD_SPEED * 0.95);
    expect(quad.speed).toBeLessThanOrEqual(QUAD_SPEED);
    expect(quad.position.z).toBeLessThan(-80);
    expect(Math.abs(quad.position.x)).toBeLessThan(0.1);
    run(quad, drive({ drive: -1 }), flat, 12);
    expect(quad.speed).toBeCloseTo(-QUAD_REVERSE, 0);
  });

  it('stops with the brake in less than 30 m', () => {
    const quad = parked();
    run(quad, drive({ drive: 1 }), flat, 15);
    const from = quad.position.z;
    run(quad, drive({ brake: true }), flat, 8);
    expect(Math.abs(quad.speed)).toBeLessThan(0.05);
    expect(from - quad.position.z).toBeLessThan(30);
  });

  it('turns to the side of the command', () => {
    for (const side of [-1, 1]) {
      const quad = parked();
      run(quad, drive({ drive: 0.4, steer: side }), flat, 3);
      expect(quad.position.x * side).toBeGreaterThan(1);
      expect(Math.abs(quad.roll)).toBeLessThan(0.25);
    }
  });

  it('holds its place on a slope, and lies along the slope', () => {
    const slope = { gravity: G, ground: (_x: number, z: number) => -z * 0.3 };
    const quad = parked(slope);
    run(quad, drive(), slope, 5);
    expect(quad.position.length()).toBeLessThan(0.3);
    expect(quad.pitch).toBeCloseTo(Math.atan(0.3), 1);
    run(quad, drive({ drive: 1 }), slope, 6);
    expect(quad.speed).toBeGreaterThan(3);
  });

  it('flies from a ramp and lands on its wheels', () => {
    const ramp = { gravity: G, ground: (_x: number, z: number) => (z > -60 || z < -66 ? 0 : (-60 - z) * 0.25) };
    const quad = parked(ramp);
    let air = 0;
    let top = 0;
    run(quad, drive({ drive: 1 }), ramp, 25, () => {
      if (!quad.grounded) air += 1 / 60;
      top = Math.max(top, quad.position.y);
      expect(Math.abs(quad.pitch)).toBeLessThan(0.8);
    });
    expect(air).toBeGreaterThan(1.5);
    expect(top).toBeLessThan(8);
    expect(quad.wheels.every((w) => w.grounded)).toBe(true);
    expect(Math.abs(quad.pitch)).toBeLessThan(0.05);
    expect(quad.position.y).toBeCloseTo(0, 1);
  });

  it('leaves a crater no faster than its slope permits', () => {
    const bowl = (z: number) => (Math.abs(z + 30) < 12 ? -1.2 * (1 + Math.cos(((z + 30) / 12) * Math.PI)) : 0);
    const steepest = (1.2 * Math.PI) / 12;
    for (const cruise of [0.5, 0.75, 1]) {
      const crater = { gravity: G, ground: (_x: number, z: number) => bowl(z) };
      const quad = parked(crater);
      let up = 0;
      run(quad, drive({ drive: cruise }), crater, 14, () => (up = Math.max(up, quad.velocity.y)));
      expect(up).toBeLessThan(QUAD_SPEED * cruise * steepest * 1.25);
    }
  });

  it('stays stable on rough ground at a low frame rate', () => {
    const rough = { gravity: G, ground: (x: number, z: number) => Math.sin(x * 1.7) * 0.12 + Math.sin(z * 2.3) * 0.15 };
    const quad = parked(rough);
    for (let i = 0; i < 400; i++) {
      quad.update(drive({ drive: 1, steer: Math.sin(i / 30) }), rough, 0.1);
      expect(quad.position.y).toBeLessThan(6);
      expect(quad.position.y).toBeGreaterThan(-0.6);
      expect(Math.abs(quad.roll)).toBeLessThan(0.86);
    }
  });
});

describe('rock field', () => {
  const field = new RockField([{ x: 7.9, z: 0, r: 0.5, top: 0.2 }, { x: -20, z: 5, r: 3, top: 2 }]);

  it('gives a small rock a height, also in the next cell', () => {
    expect(field.bump(7.9, 0)).toBeCloseTo(0.2);
    expect(field.bump(8.2, 0)).toBeGreaterThan(0.1);
    expect(field.bump(9, 0)).toBe(0);
  });

  it('gives a large rock a height only for a vehicle that is on top of it', () => {
    const rock = field.solid(-16, 5)[0]!;
    expect(field.bump(-20, 5, new Set([rock]))).toBeCloseTo(2);
  });

  it('gives a large rock no height, and finds it as solid', () => {
    expect(field.bump(-20, 5)).toBe(0);
    expect(field.solid(-16, 5)).toHaveLength(1);
    expect(field.solid(8, 0)).toHaveLength(0);
  });
});

describe.each(Object.keys(SOILS) as BodyId[])('quad on %s', (body) => {
  const { mu, radius } = BODIES[body];
  const world: QuadWorld = { gravity: quadGravity(mu / (radius * radius)), ground: () => 0 };

  it('rests on its wheels, drives 100 m, and stops', () => {
    const quad = parked(world);
    run(quad, drive(), world, 2);
    expect(Math.abs(quad.position.y)).toBeLessThan(0.02);
    expect(quad.wheels.every((w) => w.grounded)).toBe(true);
    run(quad, drive({ drive: 1 }), world, 14);
    expect(-quad.position.z).toBeGreaterThan(100);
    const from = quad.position.z;
    run(quad, drive({ brake: true }), world, 8);
    expect(Math.abs(quad.speed)).toBeLessThan(0.05);
    expect(from - quad.position.z).toBeLessThan(30);
  });

  it('has the structures of its base', () => {
    expect(STRUCTURES[body]!.length).toBeGreaterThan(0);
  });
});

describe('quad on the cliff of Mercury', () => {
  it('goes up and down and stays on its wheels', () => {
    const { mu, radius } = BODIES.mercury;
    const ground = (x: number, z: number) => mercuryRelief(x, z, SITES.mercury!.flatRadius);
    const world: QuadWorld = { gravity: mu / (radius * radius), ground };
    for (const [from, yaw] of [[-900, Math.PI / 2], [-1600, -Math.PI / 2]] as const) {
      const quad = new Quad();
      quad.place(from, 0, yaw, world);
      let above = 0;
      run(quad, drive({ drive: 1 }), world, 60, () => {
        above = Math.max(above, quad.position.y - ground(quad.position.x, quad.position.z));
      });
      expect(Number.isFinite(quad.position.y)).toBe(true);
      expect(Math.abs(quad.position.x - from)).toBeGreaterThan(200);
      expect(above).toBeLessThan(15);
    }
  });
});
