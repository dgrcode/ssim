import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MOON_IDS } from '../src/core/moons';
import { SITES, siteFrame } from '../src/core/sites';
import type { BodyId } from '../src/core/types';
import { HELD_ORBIT_PERIOD, ORBIT_ALTITUDE } from '../src/flight/config';
import { pathPosition, type TransferPath } from '../src/flight/path';
import { orbitRate, referenceBodyAt } from '../src/flight/world';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { createSim, type Sim } from './flight.harness';

/** Puts the ship in the autopilot orbit of a body. */
function orbiting(body: BodyId): Sim {
  const sim = createSim(({ state }) => {
    state.phase = 'space';
    state.ship.referenceBody = body;
  });
  sim.step();
  return sim;
}

const siteDistance = (sim: Sim, body: BodyId) =>
  sim.state().ship.position.distanceTo(siteFrame(SITES[body]!, BODIES[body], sim.ctx.ephemeris, sim.state().time).origin);

describe('flight at the moons', () => {
  it.each(MOON_IDS)('%s: orbit, landing, and take-off', (body) => {
    const sim = orbiting(body);
    expect(sim.state().ship).toMatchObject({ referenceBody: body, autopilot: 'orbit' });
    expect(sim.altitude(body)).toBeCloseTo(ORBIT_ALTITUDE[body]!, -2);
    sim.record.alerts = {};
    sim.record.lowest = Infinity;
    sim.send('land');
    sim.scale(3000);
    sim.until(() => sim.state().phase === 'landed', 900);
    expect(sim.state().ship).toMatchObject({ landedOn: body, crashIndicator: false });
    expect(siteDistance(sim, body)).toBeLessThan(1);
    expect(sim.record.lowest).toBeGreaterThan(-1);
    for (const level of Object.values(sim.record.alerts)) expect(level).toBeLessThan(3);
    const site = siteFrame(SITES[body]!, BODIES[body], sim.ctx.ephemeris, sim.state().time).origin;
    expect(referenceBodyAt(sim.ctx, site)).toBe(body);
    sim.send('takeOff');
    sim.until(() => sim.state().phase === 'space', 900);
    expect(sim.state().ship).toMatchObject({ referenceBody: body, autopilot: 'orbit', crashIndicator: false });
    expect(sim.altitude(body) / ORBIT_ALTITUDE[body]!).toBeCloseTo(1, 1);
    expect(sim.record.lowest).toBeGreaterThan(-1);
  }, 30_000);

  it('holds an orbit with the jets only where a free orbit is not possible', () => {
    for (const body of MOON_IDS) {
      const { radius, mu, parent } = BODIES[body];
      const orbit = radius + ORBIT_ALTITUDE[body]!;
      const distance = ephemeris.position(body, 0, new Vector3()).distanceTo(ephemeris.position(parent!, 0, new Vector3()));
      const hill = distance * Math.cbrt(mu / (3 * BODIES[parent!].mu));
      if (HELD_ORBIT_PERIOD[body]) {
        expect(orbitRate(BODIES[body], orbit) * orbit, body).toBeGreaterThan(Math.sqrt((2 * mu) / orbit));
      } else expect(orbit, body).toBeLessThan(hill / 2);
    }
  });

  it('keeps a path between moons outside their planet', () => {
    const sim = orbiting('io');
    const { ctx } = sim;
    let nearest = Infinity;
    for (let hour = 0; hour < 90; hour += 3) {
      ctx.state.time += 3 * 3600;
      const path: TransferPath = {
        from: { kind: 'orbit', body: 'io', u: new Vector3(1, 0, 0), normal: new Vector3(0, 1, 0), radius: 2e6, rate: 1e-3 },
        to: 'europa', radius: 2e6,
      };
      for (let s = 0.01; s < 1; s += 0.01) {
        const point = pathPosition(ctx, path, { s, elapsed: 1e4 * s, left: 1e4 * (1 - s), settle: 500, nearTurn: false });
        nearest = Math.min(nearest, point.distanceTo(ephemeris.position('jupiter', ctx.state.time, new Vector3())));
      }
    }
    expect(nearest).toBeGreaterThan(BODIES.jupiter.radius * 1.1);
  });

  it.each<[BodyId, BodyId, boolean]>([
    ['mars', 'phobos', false],
    ['jupiter', 'io', false],
    ['io', 'europa', false],
    ['titan', 'saturn', false],
    ['earth', 'titan', true],
    ['charon', 'pluto', false],
  ])('flies from %s to %s', (from, to, fast) => {
    const sim = orbiting(from);
    sim.send('setTarget', { body: to });
    if (fast) sim.send('toggleFastTravel');
    sim.scale(3000);
    sim.until(() => sim.state().ship.autopilot === 'orbit' && sim.state().ship.referenceBody === to, 900);
    expect(sim.altitude(to) / (ORBIT_ALTITUDE[to] ?? 1)).toBeCloseTo(1, 1);
  }, 30_000);
});
