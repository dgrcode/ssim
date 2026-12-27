import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { createBus } from '../src/core/bus';
import { createInput, createState, dateToGameTime } from '../src/core/state';
import type { AlertLevel, BodyId, GameContext } from '../src/core/types';
import { createFlight } from '../src/flight/flight';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

const LEVELS: AlertLevel[] = ['normal', 'warning', 'critical', 'failure'];

/** Runs the flight module at 60 fps and records the worst values of a run. */
export function createSim(prepare?: (ctx: GameContext) => void) {
  const ctx = {
    state: createState(dateToGameTime(new Date('2026-12-23T18:00:00Z'))),
    input: createInput(),
    bus: createBus(),
    bodies: BODIES,
    ephemeris,
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    draw: null,
    cameraPosition: new Vector3(),
    ui: null as unknown as HTMLElement,
    renderer: null as never,
    quality: 'low',
    toRender: (world: Vector3, out: Vector3) => out.copy(world),
    groundClearance: null,
  } satisfies GameContext as GameContext;
  ctx.state.phase = 'launchpad';
  prepare?.(ctx);
  const flight = createFlight(ctx);
  flight.init();

  const record = { alerts: {} as Record<string, number>, lowest: Infinity, frames: 0 };

  function altitude(body: BodyId) {
    return ctx.state.ship.position.distanceTo(ephemeris.position(body, ctx.state.time, new Vector3())) - BODIES[body].radius;
  }

  let wanted: number | null = null;

  function step(real = 1 / 60) {
    const { state } = ctx;
    if (wanted !== null && state.timeScaleTarget === 1 && state.phase !== 'landed') ctx.bus.send('setTimeScale', { scale: wanted });
    const game = real * state.timeScale;
    state.time += game;
    flight.update({ real, game });
    record.frames++;
    record.lowest = Math.min(record.lowest, state.environment.altitude);
    for (const [key, value] of Object.entries(state.environment.alerts)) {
      record.alerts[key] = Math.max(record.alerts[key] ?? 0, LEVELS.indexOf(value));
    }
    const values = [...state.ship.position.toArray(), ...state.ship.velocity.toArray(), ...state.ship.orientation.toArray()];
    if (!values.every(Number.isFinite)) throw new Error(`not finite in mode ${flight.mode}`);
  }

  /** Runs until the condition is true. It returns the real seconds. */
  function until(condition: () => boolean, maxReal = 600, each?: () => void): number {
    let frames = 0;
    while (!condition()) {
      step();
      each?.();
      if (++frames > maxReal * 60) {
        throw new Error(`timeout in mode ${flight.mode}, phase ${state().phase}, altitude ${state().environment.altitude}`);
      }
    }
    return frames / 60;
  }

  const state = () => ctx.state;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) step();
  };
  /** Selects a time scale, and selects it again each time that the game returns to 1x before a key moment. */
  const scale = (value: number) => {
    wanted = value;
    ctx.bus.send('setTimeScale', { scale: value });
  };

  return { ctx, flight, record, step, until, run, scale, altitude, send: ctx.bus.send, state };
}

export type Sim = ReturnType<typeof createSim>;

/** Countdown, ignition, and separation with immediate button presses, until the orbit. */
export function launch(sim: Sim, scale = 10) {
  sim.scale(scale);
  sim.send('action');
  sim.until(() => sim.state().launch.waitingFor === 'ignition');
  sim.send('action');
  sim.until(() => sim.state().launch.waitingFor === 'separation');
  sim.send('action');
  sim.until(() => sim.state().phase === 'space');
}
