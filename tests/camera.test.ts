import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { CameraRig } from '../src/view/camera';
import { createSim } from './flight.harness';

const { mu, radius } = BODIES.earth;
const still = { dragX: 0, dragY: 0, zoom: 0, stickX: 0, stickY: 0 };

/** A camera and a ship in orbit around the Earth. `fly` sets the place in the orbit and the speed relative to a circular orbit. */
function setup() {
  const { ctx } = createSim();
  const { state, camera } = ctx;
  const rig = new CameraRig();
  state.phase = 'space';
  state.booster.attached = false;
  state.ship.landedOn = null;
  state.ship.referenceBody = 'earth';
  const fly = (autopilot: 'orbit' | 'manual' | 'coast' | 'transfer', angle: number, factor = 1) => {
    const r = radius + 400e3;
    const out = new Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const ahead = new Vector3(-Math.sin(angle), 0, -Math.cos(angle));
    state.ship.position.copy(out).multiplyScalar(r).add(ephemeris.position('earth', state.time, new Vector3()));
    state.ship.velocity.copy(ahead).multiplyScalar(factor * Math.sqrt(mu / r)).add(ephemeris.velocity('earth', state.time, new Vector3()));
    state.ship.autopilot = autopilot;
  };
  const run = (seconds: number, look = still) => {
    let turned = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const before = camera.quaternion.clone();
      rig.update(ctx, 1 / 60, look);
      turned = Math.max(turned, before.angleTo(camera.quaternion));
    }
    return turned;
  };
  fly('orbit', 0);
  run(1);
  return { camera, rig, fly, run };
}

describe('camera in manual flight', () => {
  it('keeps the direction of the player', () => {
    const { camera, fly, run } = setup();
    fly('manual', 0);
    run(0.1, { ...still, dragX: 20, dragY: 5 });
    const chosen = camera.quaternion.clone();
    for (const [mode, angle, factor] of [['manual', 0.5, 1], ['coast', 1.5, 1], ['coast', 2.5, 1.6], ['manual', 3, 1.6]] as const) {
      fly(mode, angle, factor);
      run(5);
      expect(chosen.angleTo(camera.quaternion)).toBeLessThan(1e-4);
    }
  });

  it('turns over the poles without a limit', () => {
    const { camera, fly, run } = setup();
    fly('manual', 0);
    run(0.1);
    const start = camera.quaternion.clone();
    const angles = Array.from({ length: 8 }, () => (run(1, { ...still, dragY: Math.PI / 4 / 0.005 / 60 }), start.angleTo(camera.quaternion)));
    expect(angles[3]).toBeCloseTo(Math.PI, 2);
    expect(angles[7]).toBeCloseTo(0, 2);
  });

  it.each([['coast', 'a new orbit'], ['transfer', 'the autopilot']] as const)('returns gradually with %s, for %s', (mode, _reason) => {
    const { camera, fly, run } = setup();
    fly('manual', 0, 1.6);
    run(0.5, { ...still, dragX: 9, dragY: 9 });
    const chosen = camera.quaternion.clone();
    fly(mode, 0);
    expect(run(8)).toBeLessThan(0.05);
    expect(chosen.angleTo(camera.quaternion)).toBeGreaterThan(0.5);
    const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    expect(Math.asin(forward.x)).toBeCloseTo(-0.18, 2);
  });

  it('does not turn the cabin when the player releases the keys', () => {
    const { rig, fly, run } = setup();
    rig.toggle();
    fly('manual', 0);
    run(4);
    const seat = rig.cockpitOrientation.clone();
    fly('coast', 0);
    run(4);
    expect(seat.angleTo(new Quaternion().copy(rig.cockpitOrientation))).toBeLessThan(1e-4);
  });
});
