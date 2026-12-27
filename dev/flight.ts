import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { createBus } from '../src/core/bus';
import { createInput, createState, dateToGameTime } from '../src/core/state';
import type { BodyId, GameContext, GamePhase } from '../src/core/types';
import { TIME_SCALES } from '../src/flight/config';
import { createFlight } from '../src/flight/flight';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

const state = createState(dateToGameTime(new Date()));
state.phase = (new URLSearchParams(location.search).get('phase') as GamePhase | null) ?? 'launchpad';
const ctx: GameContext = {
  state,
  input: createInput(),
  bus: createBus(),
  bodies: BODIES,
  ephemeris,
  scene: new Scene(),
  camera: new PerspectiveCamera(),
  draw: null,
  cameraPosition: new Vector3(),
  renderer: null as never,
  ui: document.body,
  quality: 'low',
  toRender: (world, out) => out.copy(world),
  groundClearance: null,
};
const flight = createFlight(ctx);
flight.init();

function button(label: string, onClick: () => void) {
  const element = document.createElement('button');
  element.textContent = label;
  element.onclick = () => {
    onClick();
    element.blur();
  };
  document.getElementById('buttons')!.append(element);
}

button('Action', () => ctx.bus.send('action'));
for (const body of Object.keys(BODIES) as BodyId[]) button(`Target ${body}`, () => ctx.bus.send('setTarget', { body }));
button('Land', () => ctx.bus.send('land'));
button('Take off', () => ctx.bus.send('takeOff'));
button('Fast travel', () => ctx.bus.send('toggleFastTravel'));
for (const scale of TIME_SCALES) button(`${scale}x`, () => ctx.bus.send('setTimeScale', { scale }));

const keys = new Set<string>();
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
const axis = (positive: string[], negative: string[]) =>
  Number(positive.some((k) => keys.has(k))) - Number(negative.some((k) => keys.has(k)));

let last = performance.now();
function loop(now: number) {
  const real = Math.min((now - last) / 1000, 0.1);
  last = now;
  Object.assign(ctx.input, {
    pitch: axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']),
    yaw: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
    roll: axis(['KeyE'], ['KeyQ']),
    thrust: axis(['ShiftLeft', 'ShiftRight'], []),
  });
  const game = real * state.timeScale;
  state.time += game;
  flight.update({ real, game });

  const env = state.environment;
  document.getElementById('out')!.textContent = [
    `phase       ${state.phase}   mode ${flight.mode}   autopilot ${state.ship.autopilot}${state.ship.crashIndicator ? '   CRASH INDICATOR' : ''}`,
    `time scale  ${state.timeScale.toFixed(0)} (selected ${state.timeScaleTarget})`,
    `launch      clock ${state.launch.clock.toFixed(0)} s   waiting for ${state.launch.waitingFor ?? '-'}`,
    `reference   ${state.ship.referenceBody}   target ${state.target ?? '-'}   fast travel ${state.ship.fastTravel.toFixed(2)}`,
    `altitude    ${(env.altitude / 1000).toFixed(3)} km`,
    `speed       ${env.speed.toFixed(0)} m/s   gravity ${env.gravity.toFixed(2)} m/s²`,
    `air         ${env.pressure.toFixed(0)} Pa   ${env.temperature.toFixed(0)} K`,
    `alerts      ${Object.entries(env.alerts).map(([k, v]) => `${k}=${v}`).join(' ')}`,
    `target      ${env.targetDistance === null ? '-' : `${(env.targetDistance / 1000).toFixed(0)} km`}   arrival ${env.arrivalTime?.toFixed(0) ?? '-'} s`,
    `radio       ${env.radioDelay.toFixed(2)} s`,
    `booster     attached ${state.booster.attached}   fuel ${state.booster.fuel.toFixed(2)}   landed ${state.booster.landed}`,
  ].join('\n');
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
Object.assign(window, { game: ctx });
