import { Quaternion, Vector3 } from 'three';
import type { ControlInput, GameState } from './types';

const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12);

export function dateToGameTime(date: Date): number {
  return (date.getTime() - J2000_UNIX_MS) / 1000;
}

export function createInput(): ControlInput {
  return { pitch: 0, yaw: 0, roll: 0, thrust: 0, moveX: 0, moveForward: 0, lookX: 0, lookY: 0, jump: false };
}

/** Creates the state at the start of a game. The flight module places the vehicle on the Earth pad. */
export function createState(time: number): GameState {
  const rigid = () => ({ position: new Vector3(), velocity: new Vector3(), orientation: new Quaternion(), throttle: 0 });
  return {
    time,
    timeScale: 1,
    timeScaleTarget: 1,
    timeLimitReason: null,
    phase: 'crew',
    view: 'third-person',
    photo: false,
    target: null,
    ship: { ...rigid(), autopilot: 'hold', landedOn: 'earth', referenceBody: 'earth', crashIndicator: false, fastTravel: 0, thrusters: new Vector3() },
    booster: { ...rigid(), attached: true, fuel: 1, landed: false, returning: false, density: 0, thrusters: new Vector3() },
    captain: { position: new Vector3(), velocity: new Vector3(), orientation: new Quaternion(), lookPitch: 0, grounded: true, quad: null, jetpack: null, jets: 0, height: 0, sunlit: true },
    crew: [],
    crewStage: { people: [], captain: null, focus: null, closeUp: false, orbit: { yaw: 0, pitch: 0, zoom: 1 }, free: { x: 0, y: 0, width: 1, height: 1 } },
    launch: { events: [], clock: -10, waitingFor: 'countdown' },
    environment: {
      altitude: 0, speed: 0, gravity: 0, pressure: 0, density: 0, temperature: 0, atmosphere: null,
      alerts: { pressure: 'normal', temperature: 'normal', aerodynamic: 'normal', atmosphere: 'normal' },
      targetDistance: null, arrivalTime: null, radioDelay: 0,
    },
  };
}
