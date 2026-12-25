import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyId } from '../src/core/types';
import { ephemeris } from '../src/space/ephemeris';
import { CameraRig } from '../src/view/camera';
import { createSim, launch } from './flight.harness';

const still = { dragX: 0, dragY: 0, zoom: 0, stickX: 0, stickY: 0 };
const DEG = Math.PI / 180;

/** Flies with a camera and records each frame in which the view changes suddenly. With `orbit`, it starts in the orbit of that body. */
function trip(view: 'outside' | 'inside', orbit?: BodyId) {
  const sim = createSim(orbit && (({ state }) => {
    state.phase = 'space';
    state.ship.referenceBody = orbit;
    state.booster.returning = true;
  }));
  const { ctx } = sim;
  const rig = new CameraRig();
  if (view === 'inside') rig.toggle();
  const jumps: string[] = [];
  let look = still;
  let last: { q: Quaternion; offset: Vector3; ups: Map<BodyId, Vector3>; fov: number; turn: number } | null = null;
  const near = (['earth', 'moon', 'mars', 'venus', 'jupiter', 'saturn', 'mercury', 'phobos', 'io', 'europa', 'titan'] as const);
  const step = () => {
    sim.step();
    rig.update(ctx, 1 / 60, look);
    const { ship, time } = ctx.state;
    const q = ctx.camera.quaternion.clone();
    const offset = ctx.cameraPosition.clone().sub(ship.position);
    const ups = new Map<BodyId, Vector3>(near.map((id) => [id, ship.position.clone().sub(ephemeris.position(id, time, new Vector3())).normalize()]));
    if (last) {
      /** The smallest turn in the frame of the stars and in the frames that turn with the direction to a body. */
      let turn = last.q.angleTo(q);
      for (const [id, up] of ups) {
        const carried = new Quaternion().setFromUnitVectors(last.ups.get(id)!, up);
        turn = Math.min(turn, carried.multiply(last.q).angleTo(q));
      }
      const move = Math.abs(offset.length() - last.offset.length());
      const zoom = Math.abs(ctx.camera.fov - last.fov);
      if (ctx.state.view !== 'cinematic' && (turn / DEG > 2.4 || move > Math.max(6, 0.1 * last.offset.length()) || zoom > 2)) {
        jumps.push(`${ctx.state.phase}/${ship.autopilot}/${ship.referenceBody}/${ctx.state.view} alt ${(ctx.state.environment.altitude / 1e3).toFixed(0)} km x${ctx.state.timeScale.toFixed(0)}: turn ${(turn / DEG).toFixed(1)} deg, move ${move.toFixed(1)} m, fov ${zoom.toFixed(1)}`);
      }
      last = { q, offset, ups, fov: ctx.camera.fov, turn };
    } else last = { q, offset, ups, fov: ctx.camera.fov, turn: 0 };
  };
  const until = (condition: () => boolean, max = 400) => {
    for (let n = 0; !condition(); n++) {
      if (n > max * 60) throw new Error(`timeout ${ctx.state.phase} ${ctx.state.ship.autopilot} ${ctx.state.ship.referenceBody}`);
      step();
    }
  };
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) step(); };
  return { sim, ctx, jumps, step, until, run, look: (value: typeof still) => { look = value; } };
}

describe('camera on a complete trip', () => {
  it.each([['outside', false], ['outside', true], ['inside', false], ['inside', true]] as const)('%s does not jump, player turned the view: %s', (view, turned) => {
    const t = trip(view);
    launch(t.sim);
    t.run(3);
    t.jumps.length = 0;
    const found: Record<string, string[]> = {};
    const part = (name: string) => { found[name] = t.jumps.splice(0); };
    const go = (body: BodyId, fast: boolean, scale: number) => {
      t.sim.send('setTarget', { body });
      t.run(1);
      if (fast) t.sim.send('toggleFastTravel');
      t.run(1);
      if (turned) {
        t.look({ ...still, dragX: 2, dragY: 1 });
        t.run(1);
        t.look(still);
      }
      t.sim.scale(scale);
      t.until(() => t.ctx.state.ship.autopilot === 'orbit' && t.ctx.state.ship.referenceBody === body);
      t.run(6);
      part(body);
    };
    go('moon', false, 1000);
    t.sim.send('land');
    t.until(() => t.ctx.state.phase === 'landed');
    t.run(3);
    part('landing');
    t.sim.scale(10);
    t.sim.send('takeOff');
    t.until(() => t.ctx.state.phase === 'space');
    t.run(3);
    part('take-off');
    go('mars', true, 100);
    go('saturn', true, 1000);
    expect(found).toEqual({ moon: [], landing: [], 'take-off': [], mars: [], saturn: [] });
  }, 60000);

  it.each([['outside', 'mars'], ['inside', 'mars'], ['outside', 'jupiter'], ['inside', 'jupiter']] as const)('%s does not jump near the moons of %s', (view, planet) => {
    const t = trip(view, planet);
    t.run(3);
    t.jumps.length = 0;
    const stops: [BodyId, boolean][] = planet === 'mars' ? [['phobos', false], ['mars', false]] : [['io', false], ['europa', false], ['titan', true]];
    for (const [body, fast] of stops) {
      t.sim.send('setTarget', { body });
      t.run(1);
      if (fast) t.sim.send('toggleFastTravel');
      t.sim.scale(1000);
      t.until(() => t.ctx.state.ship.autopilot === 'orbit' && t.ctx.state.ship.referenceBody === body);
      t.run(3);
    }
    expect(t.jumps).toEqual([]);
  }, 60000);
});
