import { describe, expect, it } from 'vitest';
import { flightWorld, wayOut, type Circle } from '../src/people/jet-flight';
import { STRUCTURES } from '../src/people/surface';
import { coastline, earthRelief } from '../src/people/terrain-height';
import { SITES } from '../src/core/sites';
import { BODIES } from '../src/space/bodies';
import { CEILING, FLY_SPEED, hasWings, Jetpack, speedLimit, TOUCHDOWN_SPEED, wingSpeed, type FlyCommand, type FlyWorld } from '../src/people/jetpack';

const world = (gravity: number, radius: number, density: number, ground: FlyWorld['ground'] = () => 0): FlyWorld => ({ gravity, radius, density, ground });
const earth = world(9.82, 6.371e6, 1.225);
const moon = world(1.62, 1.7374e6, 0);
const mars = world(3.73, 3.3895e6, 0.015);
const venus = world(8.87, 6.0518e6, 64.8);
const titan = world(1.35, 2.5747e6, 5.4);
const phobos = world(0.0057, 11267, 0);
const all = { earth, moon, mars, venus, titan, phobos };
const fly = (over: Partial<FlyCommand> = {}): FlyCommand => ({ forward: 0, turn: 0, up: false, down: false, ...over });

function run(jet: Jetpack, command: FlyCommand, on: FlyWorld, seconds: number, each: () => void = () => {}) {
  for (let i = 0; i < seconds * 60; i++) {
    jet.update(command, on, 1 / 60);
    each();
  }
}

function raised(on: FlyWorld, seconds = 5) {
  const jet = new Jetpack();
  run(jet, fly({ up: true }), on, seconds);
  return jet;
}

describe('jetpack', () => {
  it('has wings only where the air can carry them', () => {
    expect(Object.entries(all).filter(([, w]) => hasWings(w)).map(([name]) => name)).toEqual(['earth', 'venus', 'titan']);
    expect(wingSpeed(mars) / wingSpeed(earth)).toBeCloseTo(5.57, 1);
    expect(wingSpeed(earth) / wingSpeed(titan)).toBeCloseTo(5.66, 1);
    expect(wingSpeed(earth) / wingSpeed(venus)).toBeCloseTo(7.65, 1);
  });

  it.each(Object.entries(all))('rises, holds its height, and lands softly on %s', (_, on) => {
    const jet = raised(on);
    expect(jet.y).toBeGreaterThan(5);
    run(jet, fly(), on, 5);
    const height = jet.y;
    run(jet, fly(), on, 10);
    expect(jet.y).toBeCloseTo(height, 1);
    let touch = 0;
    run(jet, fly({ down: true }), on, 60, () => { if (!jet.grounded) touch = jet.vy; });
    expect(jet.grounded).toBe(true);
    expect(Math.abs(touch)).toBeLessThan(TOUCHDOWN_SPEED + 0.3);
  });

  it.each(Object.entries(all))('stays below its speed limit on %s, and stops without a command', (_, on) => {
    const jet = raised(on);
    let top = 0;
    run(jet, fly({ forward: 1 }), on, 40, () => { top = Math.max(top, jet.speed); });
    expect(top).toBeGreaterThan(3);
    expect(top).toBeLessThanOrEqual(Math.min(FLY_SPEED, speedLimit(on)) + 0.01);
    run(jet, fly(), on, 30);
    expect(jet.speed).toBeLessThan(0.1);
  });

  it('cannot leave a small moon', () => {
    const escape = Math.sqrt(2 * phobos.gravity * phobos.radius);
    const jet = raised(phobos, 20);
    run(jet, fly({ forward: 1, up: true }), phobos, 60, () => expect(Math.hypot(jet.speed, jet.vy)).toBeLessThan(escape));
  });

  it('is slow in the thick air of Venus', () => {
    const jet = raised(venus);
    run(jet, fly({ forward: 1 }), venus, 20);
    expect(jet.speed * 3.6).toBeGreaterThan(25);
    expect(jet.speed * 3.6).toBeLessThan(50);
  });

  it('lets the wings carry the weight at speed, and the jets carry it at a stop', () => {
    const jet = raised(earth);
    expect(jet.lift).toBe(0);
    run(jet, fly({ forward: 1 }), earth, 25);
    expect(jet.lift).toBe(1);
    expect(jet.jets.y).toBeLessThan(1);
    run(jet, fly(), earth, 25);
    expect(jet.wings).toBe(0);
    expect(jet.jets.y).toBeCloseTo(earth.gravity, 1);
  });

  it('flies over a hill without a command to rise', () => {
    const hills = world(1.62, 1.7374e6, 0, (_x, z) => 150 * Math.exp(-(((z + 900) / 250) ** 2)));
    const jet = raised(hills, 2);
    let least = Infinity;
    run(jet, fly({ forward: 1 }), hills, 30, () => { least = Math.min(least, jet.y - hills.ground(jet.x, jet.z)); });
    expect(jet.z).toBeLessThan(-1300);
    expect(least).toBeGreaterThan(1);
  });

  it('does not pass its ceiling', () => {
    expect(raised(moon, 200).y).toBeLessThan(CEILING + 0.1);
  });

  it('turns to the right with a positive command', () => {
    const jet = raised(moon);
    run(jet, fly({ forward: 1, turn: 1 }), moon, 1);
    expect(jet.vx).toBeGreaterThan(0);
    expect(jet.bank).toBeGreaterThan(0);
  });

  /** Lands from a place in the air. It returns the place of the landing, or `null` after 90 s. */
  function land(x: number, z: number, height: number, id: 'earth' | 'moon', circles: Circle[]) {
    const flat = SITES[id]!.flatRadius;
    const jet = new Jetpack();
    const ground = (px: number, pz: number) => (id === 'earth' ? earthRelief(px, pz, flat) : 0);
    const on = flightWorld(BODIES[id], ground, circles, flat, () => jet.y);
    jet.place(x, on.ground(x, z) + height, z, 0);
    for (let i = 0; i < 90 * 60 && !jet.grounded; i++) jet.update(fly({ down: true, drift: wayOut(jet, on, circles, flat) }), on, 1 / 60);
    return jet.grounded ? jet : null;
  }

  it('lands next to a roof, and not on it', () => {
    const base = STRUCTURES.moon![0]!;
    const jet = land(base.x + 1, base.z, 60, 'moon', [base])!;
    expect(Math.hypot(jet.x - base.x, jet.z - base.z)).toBeGreaterThanOrEqual(base.r);
    expect(jet.y).toBeCloseTo(0, 1);
  });

  it('flies back to the coast before it lands', () => {
    const { flatRadius } = SITES.earth!;
    const jet = land(coastline(0, flatRadius) + 400, 0, 30, 'earth', [])!;
    expect(jet.x).toBeLessThan(coastline(jet.z, flatRadius) + 2);
  });

  it('stays above the water of the sea', () => {
    const { flatRadius } = SITES.earth!;
    const on = flightWorld(BODIES.earth, (x, z) => earthRelief(x, z, flatRadius), [], flatRadius, () => 100);
    for (const far of [10, 100, 400, 3000]) expect(on.ground(coastline(50, flatRadius) + far, 50)).toBeCloseTo(0, 5);
  });
});
