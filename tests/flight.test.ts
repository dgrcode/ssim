import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BOOSTER_HEIGHT, SITES, siteFrame } from '../src/core/sites';
import { AIRLESS_GROUND, airlessGroundTemperature, alertsFor, heatingTemperature, sampleAtmosphere, sunlightTemperature, thinAirTemperature } from '../src/flight/atmosphere';
import { sunVisible } from '../src/flight/environment';
import { FAST_TRAVEL_FRACTION, SPEED_OF_LIGHT, TIME_SCALES } from '../src/flight/config';
import { BODIES } from '../src/space/bodies';
import { createSim, launch, type Sim } from './flight.harness';

function siteState(sim: Sim, body: 'earth' | 'moon', position: Vector3) {
  const frame = siteFrame(SITES[body]!, BODIES[body], sim.ctx.ephemeris, sim.state().time);
  return position.clone().sub(frame.origin).applyQuaternion(frame.orientation.clone().invert());
}

const uprightError = (sim: Sim, body: 'earth' | 'moon', subject: { position: Vector3; orientation: Quaternion } = sim.state().ship) => {
  const { orientation: q, position } = subject;
  const up = position.clone().sub(sim.ctx.ephemeris.position(body, sim.state().time, new Vector3())).normalize();
  return new Vector3(0, 1, 0).applyQuaternion(q).angleTo(up);
};

describe('pad and launch', () => {
  it('holds the stack on the pad and moves it with the Earth', () => {
    const sim = createSim();
    sim.scale(3000);
    sim.run(10);
    const local = siteState(sim, 'earth', sim.state().booster.position);
    expect(local.distanceTo(new Vector3(0, 20, 0))).toBeLessThan(0.5);
    expect(siteState(sim, 'earth', sim.state().ship.position).y).toBeCloseTo(20 + BOOSTER_HEIGHT, 0);
    expect(sim.state().timeScale).toBe(1);
    expect(sim.state().ship.autopilot).toBe('coast');
  });

  it('flies to a stable orbit and lands the booster', () => {
    const sim = createSim();
    sim.scale(3000);
    sim.send('action');
    const countdown = sim.until(() => sim.state().launch.waitingFor === 'ignition');
    expect(countdown).toBeCloseTo(10, 0);
    sim.run(5);
    expect(sim.state().launch.clock).toBe(0);
    sim.send('action');
    const start = sim.state().ship.position.clone();
    let previous = sim.state().ship.position.clone().sub(sim.ctx.ephemeris.position('earth', sim.state().time, new Vector3()));
    let jump = 0;
    let gees = 0;
    let lastVelocity: Vector3 | null = null;
    const watch = () => {
      const { ship, time, timeScale } = sim.state();
      const relative = ship.position.clone().sub(sim.ctx.ephemeris.position('earth', time, new Vector3()));
      const velocity = ship.velocity.clone().sub(sim.ctx.ephemeris.velocity('earth', time, new Vector3()));
      jump = Math.max(jump, Math.abs(relative.distanceTo(previous) - (velocity.length() * timeScale) / 60));
      if (lastVelocity) gees = Math.max(gees, velocity.distanceTo(lastVelocity) / (timeScale / 60) / 9.81);
      previous = relative;
      lastVelocity = velocity;
    };
    sim.step();
    previous = sim.state().ship.position.clone().sub(sim.ctx.ephemeris.position('earth', sim.state().time, new Vector3()));
    sim.until(() => sim.state().launch.clock >= 8, 60, watch);
    expect(siteState(sim, 'earth', sim.state().booster.position).x).toBeLessThan(2);
    expect(Math.abs(siteState(sim, 'earth', sim.state().booster.position).z)).toBeLessThan(2);
    expect(start.distanceTo(sim.state().ship.position)).toBeGreaterThan(0);
    sim.until(() => sim.state().launch.waitingFor === 'separation', 120, watch);
    sim.send('action');
    expect(sim.state().booster.attached).toBe(false);
    sim.until(() => sim.state().phase === 'space', 120, watch);
    expect(sim.state().ship.autopilot).toBe('orbit');
    expect(sim.state().environment.altitude).toBeGreaterThan(190e3);
    expect(sim.state().environment.speed).toBeCloseTo(7788, -2);
    expect(jump).toBeLessThan(400);
    expect(gees).toBeLessThan(4);
    sim.until(() => sim.state().booster.landed, 200);
    const local = siteState(sim, 'earth', sim.state().booster.position);
    expect(local.distanceTo(new Vector3(110, 0, 20))).toBeLessThan(2);
    expect(uprightError(sim, 'earth', sim.state().booster)).toBeLessThan(0.01);
    expect(sim.state().booster.fuel).toBeGreaterThan(0);
    sim.step();
    expect(sim.state().launch.events.every((e) => e.done)).toBe(true);
    expect(sim.record.lowest).toBeGreaterThan(0);
    expect(sim.record.alerts).toMatchObject({ pressure: 0, atmosphere: 0 });
    expect(sim.record.alerts.aerodynamic).toBeLessThan(3);
    expect(sim.record.alerts.temperature).toBeLessThan(3);
    const altitude = sim.altitude('earth');
    sim.scale(3000);
    sim.run(60);
    expect(sim.altitude('earth')).toBeCloseTo(altitude, -1);
    expect(sim.state().timeScale).toBeGreaterThan(300);
    expect(sim.state().timeScale).toBeLessThan(700);
    expect(sim.state().timeLimitReason).toBe('orbit');
  });

  it('accepts late and early button presses at all time scales', () => {
    for (const scale of TIME_SCALES) {
      const sim = createSim();
      sim.scale(scale);
      sim.send('separate');
      sim.send('ignite');
      sim.send('action');
      sim.until(() => sim.state().launch.waitingFor === 'ignition', 30);
      sim.send('separate');
      sim.run(3);
      sim.send('action');
      sim.send('action');
      expect(sim.state().booster.attached).toBe(true);
      sim.until(() => sim.state().launch.waitingFor === 'separation', 200);
      const late = scale * 2;
      sim.run(late > 600 ? 120 : 30);
      expect(sim.state().launch.clock).toBe(150);
      sim.send('action');
      sim.until(() => sim.state().phase === 'space', 600);
      sim.until(() => sim.state().booster.landed, 900);
      expect(siteState(sim, 'earth', sim.state().booster.position).distanceTo(new Vector3(110, 0, 20))).toBeLessThan(2);
      expect(sim.record.lowest).toBeGreaterThan(0);
    }
  }, 30000);
});

describe('time speed and late events', () => {
  it('changes the time scale gradually, in about 1.5 s', () => {
    const sim = createSim((ctx) => (ctx.state.phase = 'space'));
    sim.scale(100);
    let previous = sim.state().timeScale;
    let step = 0;
    const real = sim.until(() => sim.state().timeScale === 100, 5, () => {
      step = Math.max(step, sim.state().timeScale / previous);
      previous = sim.state().timeScale;
    });
    expect(real).toBeGreaterThan(1);
    expect(real).toBeLessThan(2.5);
    expect(step).toBeLessThan(1.15);
    sim.send('setTimeScale', { scale: 7 });
    expect(sim.state().timeScaleTarget).toBe(100);
  });

  const select = (sim: Sim, scale: number) => sim.send('setTimeScale', { scale });

  it('returns to 1x before a separation and an orbit, one time for each', () => {
    const sim = createSim();
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    select(sim, 3000);
    sim.until(() => sim.state().launch.waitingFor === 'separation');
    expect(sim.state().timeScaleTarget).toBe(1);
    expect(sim.state().timeScale).toBeLessThan(1.2);
    sim.send('action');
    select(sim, 3000);
    sim.until(() => sim.state().phase === 'space');
    expect(sim.state().timeScale).toBeLessThan(1.2);
    sim.send('setTarget', { body: 'moon' });
    sim.send('toggleFastTravel');
    select(sim, 3000);
    sim.until(() => sim.state().timeScale > 1000);
    const real = sim.until(() => sim.state().timeScaleTarget === 1);
    expect(real).toBeGreaterThan(1);
    expect(sim.flight.mode).toBe('transfer');
    const wait = sim.until(() => sim.flight.mode === 'orbit');
    expect(sim.state().timeScale).toBeLessThan(1.2);
    expect(wait).toBeLessThan(40);
  });

  it('lets the player increase the time scale again before the same moment', () => {
    const sim = createSim();
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    select(sim, 100);
    sim.until(() => sim.state().timeScaleTarget === 1);
    select(sim, 30);
    sim.until(() => sim.state().launch.waitingFor === 'separation');
    expect(sim.state().timeScaleTarget).toBe(30);
  });

  it('returns the booster after a separation from orbit', () => {
    const sim = createSim();
    sim.scale(10);
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    sim.until(() => sim.state().ship.autopilot === 'orbit', 200);
    sim.run(137);
    expect(sim.state().phase).toBe('ascent');
    sim.send('action');
    let lowest = Infinity;
    sim.until(() => sim.state().booster.landed, 900, () => {
      const center = sim.ctx.ephemeris.position('earth', sim.state().time, new Vector3());
      lowest = Math.min(lowest, sim.state().booster.position.distanceTo(center) - BODIES.earth.radius);
    });
    expect(sim.state().phase).toBe('space');
    expect(lowest).toBeGreaterThan(-1);
    expect(siteState(sim, 'earth', sim.state().booster.position).distanceTo(new Vector3(110, 0, 20))).toBeLessThan(2);
  }, 30000);

  it('flies to a target that the player selected before the launch', () => {
    const sim = createSim();
    sim.send('setTarget', { body: 'moon' });
    launch(sim);
    expect(sim.flight.mode).toBe('transfer');
    sim.scale(3000);
    sim.until(() => sim.flight.mode === 'orbit', 100);
    expect(sim.state().ship.referenceBody).toBe('moon');
  });
});

describe('space', () => {
  const trip = (scale: number) => {
    const sim = createSim();
    launch(sim);
    sim.scale(scale);
    sim.send('setTarget', { body: 'moon' });
    expect(sim.flight.canFastTravel()).toBe(false);
    sim.send('toggleFastTravel');
    expect(sim.flight.mode).toBe('transfer');
    const start = sim.state().time;
    let closest = Infinity;
    const real = sim.until(() => sim.flight.mode === 'orbit', 20000, () => {
      closest = Math.min(closest, sim.altitude('earth'), sim.altitude('moon'));
    });
    return { sim, real, hours: (sim.state().time - start) / 3600, closest };
  };

  it('flies Earth to Moon in about 3.5 hours and enters orbit', () => {
    for (const scale of [1000, 3000]) {
      const { sim, real, hours, closest } = trip(scale);
      expect(hours).toBeGreaterThan(3);
      expect(hours).toBeLessThan(4);
      expect(real).toBeLessThan(30);
      expect(closest).toBeGreaterThan(90e3);
      expect(sim.state().ship.referenceBody).toBe('moon');
      sim.run(30);
      expect(sim.altitude('moon')).toBeCloseTo(100e3, -2);
    }
  });

  it('launches at 100x, but slows down before the stage separation', () => {
    const sim = createSim();
    sim.state().phase = 'launchpad';
    sim.scale(300);
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    let fastest = 0;
    const real = sim.until(() => sim.state().launch.waitingFor === 'separation', 20, () => { fastest = Math.max(fastest, sim.state().timeScale); });
    expect(fastest).toBeGreaterThan(60);
    expect(sim.state().timeScale).toBeLessThan(25);
    expect(real).toBeLessThan(12);
    sim.send('action');
    expect(sim.until(() => sim.state().phase === 'space', 20)).toBeLessThan(10);
  });

  it('builds up thrust on the pad, then rises slowly', () => {
    const sim = createSim();
    sim.state().phase = 'launchpad';
    sim.send('action');
    sim.until(() => sim.state().launch.waitingFor === 'ignition');
    sim.send('action');
    const height = () => siteState(sim, 'earth', sim.state().booster.position).y;
    const pad = height();
    sim.until(() => sim.state().launch.clock >= 2);
    expect(sim.state().phase).toBe('ascent');
    expect(sim.state().booster.throttle).toBeGreaterThan(0.8);
    expect(height()).toBeCloseTo(pad, 2);
    sim.until(() => sim.state().launch.clock >= 4);
    expect(height()).toBeGreaterThan(pad + 1);
    expect(sim.state().environment.speed * 3.6).toBeLessThan(40);
    sim.until(() => sim.state().launch.clock >= 7);
    expect(sim.state().environment.speed * 3.6).toBeGreaterThan(55);
    expect(sim.state().environment.speed * 3.6).toBeLessThan(90);
  });

  it('lands on the Moon, takes off, returns, and lands on Earth', () => {
    const { sim } = trip(3000);
    sim.send('takeOff');
    sim.send('land');
    expect(sim.state().phase).toBe('landing');
    sim.until(() => sim.state().phase === 'landed', 400);
    expect(sim.state().ship.landedOn).toBe('moon');
    expect(siteState(sim, 'moon', sim.state().ship.position).length()).toBeLessThan(1);
    expect(uprightError(sim, 'moon')).toBeLessThan(0.01);
    expect(sim.state().environment.speed).toBeLessThan(1);
    expect(sim.state().timeScaleTarget).toBe(1);

    sim.state().phase = 'surface';
    sim.send('takeOff');
    expect(sim.state().phase).toBe('surface');
    sim.state().phase = 'landed';
    sim.send('takeOff');
    expect(sim.state().phase).toBe('ascent');
    sim.send('setTimeScale', { scale: 3000 });
    sim.until(() => sim.state().phase === 'space', 100);
    expect(sim.altitude('moon')).toBeCloseTo(100e3, -3);
    expect(sim.record.lowest).toBeGreaterThan(-1);

    sim.record.alerts = {};
    sim.send('setTarget', { body: 'earth' });
    sim.until(() => sim.flight.mode === 'orbit', 100);
    expect(sim.state().ship.referenceBody).toBe('earth');
    sim.send('land');
    let fastest = 0;
    sim.until(() => sim.state().phase === 'landed', 500, () => {
      if (sim.state().environment.altitude < 2) fastest = Math.max(fastest, sim.state().environment.speed);
    });
    expect(sim.state().ship.landedOn).toBe('earth');
    expect(fastest).toBeLessThan(8);
    expect(siteState(sim, 'earth', sim.state().ship.position).distanceTo(new Vector3(-110, 0, 20))).toBeLessThan(1);
    expect(uprightError(sim, 'earth')).toBeLessThan(0.01);
    for (const level of Object.values(sim.record.alerts)) expect(level).toBeLessThan(3);
    expect(sim.record.lowest).toBeGreaterThan(-1);

    sim.send('takeOff');
    expect(sim.state().phase).toBe('launchpad');
    expect(sim.state().booster).toMatchObject({ attached: true, fuel: 1 });
    expect(sim.state().launch.waitingFor).toBe('countdown');
    sim.send('setTimeScale', { scale: 3000 });
    launch(sim);
  });

  it('transfers first when the player lands from a different body', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(3000);
    sim.send('setTarget', { body: 'moon' });
    sim.run(3);
    sim.send('land');
    sim.until(() => sim.state().phase === 'landed', 500);
    expect(sim.state().ship.landedOn).toBe('moon');
  });

  it('changes the target during a transfer and during a landing', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(1000);
    sim.send('setTarget', { body: 'moon' });
    sim.run(15);
    sim.send('setTarget', { body: 'earth' });
    sim.until(() => sim.flight.mode === 'orbit', 200);
    expect(sim.state().ship.referenceBody).toBe('earth');
    sim.send('land');
    sim.run(20);
    sim.send('setTarget', { body: 'moon' });
    expect(sim.state().phase).toBe('space');
    sim.until(() => sim.flight.mode === 'orbit' && sim.state().ship.referenceBody === 'moon', 300);
    expect(sim.record.lowest).toBeGreaterThan(0);
  });

  it('flies to the Sun and stops at a safe distance', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(3000);
    sim.send('setTarget', { body: 'sun' });
    sim.until(() => sim.flight.mode === 'orbit', 300);
    expect(sim.altitude('sun') / BODIES.sun.radius).toBeCloseTo(24, 0);
    for (const level of Object.values(sim.record.alerts)) expect(level).toBeLessThan(3);
  });

  it('uses fast travel to the Sun and back to the Moon', () => {
    for (const scale of [10, 100, 3000]) {
      const sim = createSim();
      launch(sim);
      sim.scale(scale);
      sim.send('setTarget', { body: 'sun' });
      sim.run(3);
      sim.send('toggleFastTravel');
      let previous = 0;
      let step = 0;
      let fastest = 0;
      let top = 0;
      const real = sim.until(() => sim.flight.mode === 'orbit', 7000, () => {
        const f = sim.state().ship.fastTravel;
        step = Math.max(step, Math.abs(f - previous));
        previous = f;
        top = Math.max(top, f);
        fastest = Math.max(fastest, sim.state().environment.speed);
      });
      expect(step).toBeLessThan(0.02);
      expect(fastest).toBeLessThan(FAST_TRAVEL_FRACTION * SPEED_OF_LIGHT * 1.01);
      if (scale === 10) expect(real).toBeGreaterThan(400);
      else expect(top).toBeGreaterThan(0.5);
      expect(sim.state().ship.referenceBody).toBe('sun');
      sim.send('setTarget', { body: 'moon' });
      sim.send('toggleFastTravel');
      sim.until(() => sim.flight.mode === 'orbit', 7000);
      expect(sim.state().ship.referenceBody).toBe('moon');
    }
  }, 40000);

  it('stops fast travel smoothly', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(10);
    sim.send('setTarget', { body: 'sun' });
    sim.send('toggleFastTravel');
    sim.run(10);
    sim.send('toggleFastTravel');
    sim.run(5);
    expect(sim.state().ship.fastTravel).toBe(0);
    expect(sim.state().ship.autopilot).toBe('coast');
  });
});

describe('manual flight and safety', () => {
  it('sets the autopilot mode exactly', () => {
    const sim = createSim();
    launch(sim);
    sim.run(2);
    sim.ctx.input.pitch = 1;
    sim.step();
    expect(sim.state().ship.autopilot).toBe('manual');
    sim.ctx.input.pitch = 0;
    sim.step();
    expect(sim.state().ship.autopilot).toBe('coast');
  });

  it('turns with thrusters also under the autopilot, and flies a trip with the engines in the correct direction', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(1);
    sim.run(8);
    const { ship } = sim.state();
    expect(ship.thrusters.length()).toBeLessThan(0.02);
    sim.send('setTarget', { body: 'moon' });
    let power = 0;
    let turn = 0;
    for (let i = 0; i < 20 * 60; i++) {
      const before = ship.orientation.clone();
      sim.step();
      power = Math.max(power, ship.thrusters.length());
      turn = Math.max(turn, before.angleTo(ship.orientation) * 60);
    }
    expect(power).toBeGreaterThan(0.9);
    expect(turn).toBeLessThan(0.5);
    expect(ship.thrusters.length()).toBeLessThan(0.05);
  });

  it('turns with thrusters that start and stop the rotation', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(1);
    sim.run(8);
    const { ship } = sim.state();
    const turned = (seconds: number) => {
      const before = ship.orientation.clone();
      sim.run(seconds);
      return before.angleTo(ship.orientation);
    };
    sim.ctx.input.yaw = 1;
    sim.step();
    expect(ship.thrusters.z).toBeCloseTo(1);
    sim.run(1.5);
    expect(ship.thrusters.length()).toBeLessThan(0.01);
    expect(turned(1)).toBeCloseTo(0.8, 1);
    sim.ctx.input.yaw = 0;
    sim.step();
    expect(ship.thrusters.z).toBeCloseTo(-1);
    sim.run(1.5);
    expect(turned(1)).toBeLessThan(1e-6);
  });

  it('has no position jump when manual flight starts', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(100);
    sim.run(5);
    const relative = () => sim.state().ship.position.clone().sub(sim.ctx.ephemeris.position('earth', sim.state().time, new Vector3()));
    const before = relative();
    sim.ctx.input.roll = 1;
    sim.step();
    const moved = relative().distanceTo(before);
    expect(moved).toBeLessThan((sim.state().environment.speed * sim.state().timeScale) / 60 * 1.1);
  });

  it('coasts without drift at 3000x', () => {
    const sim = createSim();
    launch(sim);
    sim.ctx.input.roll = 1;
    sim.step();
    sim.ctx.input.roll = 0;
    const low = sim.altitude('earth');
    sim.scale(3000);
    let range = 0;
    sim.run(20);
    const start = sim.state().time;
    sim.until(() => sim.state().time - start > 5 * 5400, 600, () => {
      range = Math.max(range, Math.abs(sim.altitude('earth') - low));
    });
    expect(range).toBeLessThan(500);
    expect(sim.state().ship.crashIndicator).toBe(false);
  });

  it('coasts far from all bodies with large time steps', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(3000);
    sim.send('setTarget', { body: 'sun' });
    sim.until(() => sim.flight.mode === 'orbit', 300);
    const distance = sim.altitude('sun');
    sim.ctx.input.roll = 1;
    sim.step();
    sim.ctx.input.roll = 0;
    sim.run(60);
    expect(sim.state().timeScale).toBe(3000);
    expect(Math.abs(sim.altitude('sun') / distance - 1)).toBeLessThan(2e-3);
  });

  it.each([1, 30, 3000])('never crashes when the player flies into the ground at %ix', (scale) => {
    for (const body of ['earth', 'moon'] as const) {
      const sim = createSim((ctx) => {
        ctx.state.phase = 'space';
        ctx.state.ship.referenceBody = body;
      });
      sim.scale(scale);
      sim.run(3);
      const point = () => {
        const { ship, time } = sim.state();
        const down = sim.ctx.ephemeris.position(body, time, new Vector3()).sub(ship.position);
        const velocity = ship.velocity.clone().sub(sim.ctx.ephemeris.velocity(body, time, new Vector3()));
        const back = velocity.lengthSq() > 100 ** 2 ? velocity.negate() : down;
        ship.orientation.setFromUnitVectors(new Vector3(0, 1, 0), back.normalize());
      };
      sim.ctx.input.thrust = 1;
      sim.until(() => sim.state().ship.crashIndicator, 3000, point);
      expect(sim.state().ship.autopilot).toBe('hold');
      sim.ctx.input.thrust = 0;
      sim.run(20);
      expect(sim.record.lowest).toBeGreaterThan(150);
      expect(sim.state().ship.autopilot).toBe('hold');
      expect(sim.state().environment.speed).toBeLessThan(5);
      const { ship, time } = sim.state();
      const radial = ship.position.clone().sub(sim.ctx.ephemeris.position(body, time, new Vector3()));
      expect(radial.angleTo(new Vector3(0, 1, 0).applyQuaternion(ship.orientation))).toBeLessThan(0.02);

      const up = () => {
        const { ship, time } = sim.state();
        const away = ship.position.clone().sub(sim.ctx.ephemeris.position(body, time, new Vector3()));
        ship.orientation.setFromUnitVectors(new Vector3(0, 1, 0), away.normalize());
      };
      sim.ctx.input.thrust = 1;
      up();
      sim.until(() => !sim.state().ship.crashIndicator, 100, up);
      expect(sim.state().ship.autopilot).toBe('manual');
    }
  }, 30000);

  it('recovers to orbit and lands after manual flight', () => {
    const sim = createSim();
    launch(sim);
    sim.scale(30);
    sim.ctx.input.thrust = 1;
    sim.ctx.input.pitch = 0.2;
    sim.run(10);
    sim.ctx.input.thrust = 0;
    sim.ctx.input.pitch = 0;
    sim.scale(3000);
    sim.run(5);
    sim.send('land');
    sim.until(() => sim.state().phase === 'landed', 900);
    expect(sim.record.lowest).toBeGreaterThan(-1);
  });
});

describe('atmosphere', () => {
  it('makes the ship cold in the shadow of the Earth, and warm again in the sunlight', () => {
    const sim = createSim();
    launch(sim);
    sim.ctx.bus.send('setTimeScale', { scale: 30 });
    const readings = Array.from({ length: 200 }, () => (sim.run(1), { visible: sunVisible(sim.ctx, sim.state().ship.position), celsius: sim.state().environment.temperature - 273.15 }));
    const steady = (visible: number) => readings.filter((r, i) => i > 25 && readings.slice(i - 25, i + 1).every((q) => q.visible === visible)).map((r) => r.celsius);
    expect(steady(1).length).toBeGreaterThan(5);
    expect(steady(0).length).toBeGreaterThan(5);
    for (const t of steady(1)) expect(t).toBeCloseTo(5, -1);
    for (const t of steady(0)) expect(t).toBeCloseTo(-73, -1);
    const steps = readings.slice(1).map((r, i) => Math.abs(r.celsius - readings[i]!.celsius));
    expect(Math.max(...steps)).toBeLessThan(30);
  });

  it('makes the captain cold in the shadow of a hill', () => {
    expect(airlessGroundTemperature(278.6, 0.8, 0.6, 0) - 273.15).toBeCloseTo(-104, -1);
    expect(airlessGroundTemperature(278.6, -0.5, 0.5, 0)).toBe(airlessGroundTemperature(278.6, -0.5, 0.5, 1));
  });

  it('makes the ground of the Moon hot at noon and very cold at night', () => {
    const at = (degrees: number) => airlessGroundTemperature(278.6, Math.cos((degrees * Math.PI) / 180), -Math.sin((degrees * Math.PI) / 180)) - 273.15;
    expect(at(0)).toBeCloseTo(117, -1);
    expect(at(60)).toBeCloseTo(55, -1);
    expect(at(180)).toBeCloseTo(-171, 0);
    const day = Array.from({ length: 180 }, (_, i) => at(i * 1.5));
    for (let i = 1; i < day.length; i++) expect(day[i]!).toBeLessThan(day[i - 1]!);
    expect(at(269)).toBeCloseTo(-178, 0);
  });

  it('makes the ground of Mercury hotter than the Moon, with alerts and no damage', () => {
    const sunlight = sunlightTemperature(0.387 * 1.496e11);
    const ground = AIRLESS_GROUND.mercury!;
    expect(airlessGroundTemperature(sunlight, 1, 0, 1, ground) - 273.15).toBeCloseTo(430, -1);
    expect(airlessGroundTemperature(sunlight, -1, 0, 1, ground) - 273.15).toBeCloseTo(-170, -1);
    const at = (au: number, up: number) => airlessGroundTemperature(sunlightTemperature(au * 1.496e11), up, Math.sqrt(1 - up * up), 1, ground);
    const level = (temperature: number) => alertsFor(null, 0, 0, temperature, 0, BODIES.mercury.temperatureLimits).temperature;
    for (const au of [0.3075, 0.387, 0.4667]) expect(level(at(au, 1))).toBe('critical');
    expect(at(0.387, 0.38)).toBeCloseTo(550, -1);
    expect(level(at(0.387, 0.38))).toBe('warning');
    expect(level(at(0.387, -1))).toBe('normal');
    expect(level(sunlightTemperature(0.3075 * 1.496e11))).toBe('normal');
  });

  it('makes Mars warm after noon and cold before sunrise, with colder air higher up', () => {
    const at = (hour: number, altitude = 0) =>
      thinAirTemperature(BODIES.mars, sampleAtmosphere(BODIES.mars, altitude)!, altitude, hour) - 273.15;
    expect(at(13)).toBeCloseTo(-4, 0);
    expect(at(5)).toBeCloseTo(-80, 0);
    const day = Array.from({ length: 48 }, (_, i) => at(i / 2));
    expect(day.indexOf(Math.max(...day))).toBe(26);
    expect(at(13, 5000)).toBeLessThan(at(13) - 20);
    expect(at(13, 20e3)).toBeLessThan(at(13, 5000));
    expect(thinAirTemperature(BODIES.earth, sampleAtmosphere(BODIES.earth, 0)!, 0, 13)).toBe(288);
  });

  const venus = {
    ...BODIES.earth, surfaceTemperature: 737,
    atmosphere: { ...BODIES.earth.atmosphere!, surfacePressure: 9.2e6, surfaceDensity: 65, scaleHeight: 15900, hazard: 'corrosive' as const },
  };
  const jupiter = {
    ...BODIES.earth, surfaceTemperature: 165, hasSolidSurface: false,
    atmosphere: { ...BODIES.earth.atmosphere!, surfacePressure: 1e5, surfaceDensity: 0.16, scaleHeight: 27000, hazard: 'unbreathable' as const },
  };

  it('has a plausible profile', () => {
    expect(sampleAtmosphere(BODIES.earth, 11000)!.temperature).toBeCloseTo(217, -1);
    expect(sampleAtmosphere(BODIES.earth, 2e5)).toBeNull();
    expect(sampleAtmosphere(venus, 50e3)!.temperature).toBeGreaterThan(300);
    expect(sampleAtmosphere(venus, 50e3)!.pressure).toBeLessThan(1e6);
    expect(sampleAtmosphere(jupiter, -100e3)!.temperature).toBeGreaterThan(300);
    expect(sampleAtmosphere(BODIES.moon, 0)).toBeNull();
  });

  it('gives alerts', () => {
    const surface = sampleAtmosphere(venus, 0)!;
    expect(alertsFor(venus.atmosphere, surface.pressure, surface.density, surface.temperature, 0))
      .toEqual({ pressure: 'failure', temperature: 'warning', aerodynamic: 'normal', atmosphere: 'critical' });
    expect(heatingTemperature(3e-4, 6000)).toBeGreaterThan(1200);
    expect(heatingTemperature(3e-4, 6000)).toBeLessThan(1900);
    expect(heatingTemperature(1.2, 100)).toBeLessThan(400);
  });
});
