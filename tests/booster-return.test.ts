import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ramped } from '../src/flight/boosterReturn';
import { createSim } from './flight.harness';

describe('booster return', () => {
  it('moves only as its engines, gravity, and the air permit', () => {
    const sim = createSim();
    sim.scale(10);
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'separation', 60);
    const { state } = sim.ctx;
    const nose = () => new Vector3(0, 1, 0).applyQuaternion(state.booster.orientation);
    const before = nose();
    sim.send('action');
    sim.send('setTimeScale', { scale: 1 });

    const log: { t: number; g: number; push: number; throttle: number; jets: number; turn: number; density: number; height: number }[] = [];
    let t = 0;
    let lastV: Vector3 | null = null;
    let lastNose = before;
    const center = new Vector3();
    while (!state.booster.landed && t < 900) {
      state.timeScale = state.timeScaleTarget = 1;
      sim.step(0.1);
      t += 0.1;
      const { booster } = state;
      const v = booster.velocity.clone().sub(sim.ctx.ephemeris.velocity('earth', state.time, new Vector3()));
      const r = booster.position.clone().sub(sim.ctx.ephemeris.position('earth', state.time, center));
      const n = nose();
      if (lastV) {
        const gravity = r.clone().multiplyScalar(-sim.ctx.bodies.earth.mu / r.length() ** 3);
        const felt = v.clone().sub(lastV).divideScalar(0.1).sub(gravity);
        log.push({ t, g: felt.length() / 9.81, push: felt.normalize().dot(n), throttle: booster.throttle, jets: booster.thrusters.length(), turn: n.angleTo(lastNose) / 0.1, density: booster.density, height: r.length() - 6371000 });
      }
      lastV = v;
      lastNose = n;
    }
    if (process.env.LOG) for (const e of log.filter((_, i) => i % 80 === 0)) console.log(Object.entries(e).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  '));

    const coast = log.filter((e, i) => log.slice(Math.max(i - 7, 0), i + 8).every((near) => near.throttle === 0) && e.density < 1e-4 && e.t > 1);
    expect(Math.max(...coast.map((e) => e.g))).toBeLessThan(0.2);
    const burn = log.filter((e) => e.throttle > 0.5 && e.t < 120);
    expect(burn.length).toBeGreaterThan(200);
    expect(Math.min(...burn.map((e) => e.push))).toBeGreaterThan(0.95);
    expect(Math.max(...log.map((e) => e.g))).toBeLessThan(6);
    expect(Math.max(...log.map((e) => e.turn))).toBeLessThan(0.4);
    expect(Math.max(...log.slice(0, 40).map((e) => e.jets))).toBeGreaterThan(0.8);
  });

  it('gains and loses speed gradually', () => {
    expect([ramped(-1, 10, 2, 2), ramped(5, 10, 2, 2), ramped(11, 10, 2, 2)]).toEqual([0, 0.5, 1]);
    expect(ramped(0.1, 10, 2, 2)).toBeLessThan(0.001);
  });
});
