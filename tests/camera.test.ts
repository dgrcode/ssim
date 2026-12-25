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
  return { ctx, camera, rig, fly, run };
}

describe('camera in space', () => {
  it.each(['orbit', 'transfer', 'coast'] as const)('goes over the poles without a limit or a jump with %s', (mode) => {
    const { camera, fly, run } = setup();
    fly(mode, 0);
    run(1);
    const start = camera.quaternion.clone();
    const step = Math.PI / 4 / 60;
    const angles = Array.from({ length: 8 }, () => {
      expect(run(1, { ...still, dragY: step / 0.005 })).toBeLessThan(step * 1.5);
      return start.angleTo(camera.quaternion);
    });
    expect(angles[3]).toBeCloseTo(Math.PI, 1);
    expect(angles[7]).toBeCloseTo(0, 1);
  });

  it('keeps the direction of the player when a landing starts', () => {
    const { ctx, camera, fly, run } = setup();
    fly('orbit', 0);
    run(2, { ...still, dragY: Math.PI / 4 / 0.005 / 60 });
    const chosen = camera.quaternion.clone();
    ctx.state.phase = 'landing';
    ctx.state.environment.altitude = 1e5;
    run(4);
    expect(chosen.angleTo(camera.quaternion)).toBeLessThan(1e-4);
  });

  it('keeps the planet in the same place of the picture when the player looks at it', () => {
    const { ctx, camera, fly, run } = setup();
    fly('orbit', 0);
    run(1, { ...still, dragY: 1.2 / 0.005 / 60 });
    const down = () => ephemeris.position('earth', ctx.state.time, new Vector3()).sub(ctx.state.ship.position).normalize().applyQuaternion(camera.quaternion.clone().invert());
    const before = down();
    for (let angle = 0; angle < 6; angle += 0.05) {
      fly('orbit', angle);
      run(1 / 60);
    }
    expect(before.angleTo(down())).toBeLessThan(1e-3);
  });
});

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

  it('keeps the direction of the player in a new orbit', () => {
    const { camera, fly, run } = setup();
    fly('manual', 0, 1.6);
    run(0.5, { ...still, dragX: 9, dragY: 9 });
    const chosen = camera.quaternion.clone();
    fly('coast', 0);
    run(8);
    expect(chosen.angleTo(camera.quaternion)).toBeLessThan(1e-4);
  });

  it('turns gradually to the target when a trip starts', () => {
    const { ctx, camera, fly, run } = setup();
    fly('manual', 0, 1.6);
    run(0.5, { ...still, dragX: 9, dragY: 9 });
    ctx.state.target = 'moon';
    fly('transfer', 0);
    expect(run(12)).toBeLessThan(0.01);
    const toMoon = ephemeris.position('moon', ctx.state.time, new Vector3()).sub(ctx.state.ship.position);
    expect(toMoon.angleTo(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion))).toBeLessThan(0.35);
  });

  it('does not turn the cabin when the player releases the keys', () => {
    const { rig, fly, run } = setup();
    rig.toggle();
    fly('manual', 0);
    run(10);
    const seat = rig.cockpitOrientation.clone();
    fly('coast', 0);
    run(4);
    expect(seat.angleTo(new Quaternion().copy(rig.cockpitOrientation))).toBeLessThan(1e-4);
  });
});
