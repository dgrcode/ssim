import { Vector3 } from 'three';
import { SITES, siteFrame } from './core/sites';
import { nextMorning } from './core/startTime';
import { floorAltitude } from './flight/world';
import type { BodyId, GameContext, GameModule, GameState } from './core/types';
import { defaultCaptain } from './view/crew';

/** The planets with a ground. */
const PLANETS = ['mercury', 'venus', 'mars'] as const;
/** The planets without a ground. */
const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const;

/** The parts of a visit to a body with a ground. `surface` is in the morning. `far` starts on foot at `FAR_PLACE`. */
const GROUND_PLACES = ['orbit', 'landing', 'surface', 'far', 'night'] as const;
/** The start of the walk for `far`, in m to the east and to the south of the site. */
const FAR_PLACE = { x: -30_000, z: 8_000 };
/** The parts of a visit to a giant planet. In `clouds` the ship falls through the cloud tops. In `floor` it is at the safety stop. */
const GIANT_PLACES = ['orbit', 'clouds', 'floor'] as const;

type Start =
  | 'countdown' | 'climb' | 'separation'
  | `${'earth' | 'moon' | (typeof PLANETS)[number]}-${(typeof GROUND_PLACES)[number]}`
  | `${(typeof GIANTS)[number]}-${(typeof GIANT_PLACES)[number]}`;

/** The places where the debug page can start, in the order of a trip. */
export const STARTS: readonly Start[] = [
  'countdown', 'climb', 'separation',
  ...(['earth', 'moon', ...PLANETS] as const).flatMap((body) => GROUND_PLACES.map((place) => `${body}-${place}` as const)),
  ...GIANTS.flatMap((body) => GIANT_PLACES.map((place) => `${body}-${place}` as const)),
];

const STEP = 1 / 60;
/** The night starts wait until `sunHeight` is less than this value. */
const NIGHT_HEIGHT = -0.3;
const MAX_STEPS = 60_000;
/** The altitude in m of the ship at the `clouds` starts. */
const CLOUD_ALTITUDE = 20_000;

export function isDebugPage(): boolean {
  return /\/debug\/?$/.test(location.pathname);
}

/** The sine of the angle of the Sun above the horizon of the site of `body`. */
function sunHeight({ state, bodies, ephemeris }: GameContext, body: BodyId): number {
  const { origin, orientation } = siteFrame(SITES[body]!, bodies[body], ephemeris, state.time);
  const toSun = ephemeris.position('sun', state.time, new Vector3()).sub(origin).normalize();
  return toSun.dot(new Vector3(0, 1, 0).applyQuaternion(orientation));
}

/** Runs only the flight module, without pictures, until `done` returns true. It selects `scale` for each step. */
function skipUntil(ctx: GameContext, flight: GameModule, scale: number, done: (state: GameState) => boolean): void {
  const { state } = ctx;
  for (let i = 0; i < MAX_STEPS; i++) {
    if (done(state)) return;
    ctx.bus.send('setTimeScale', { scale });
    const game = STEP * state.timeScale;
    state.time += game;
    flight.update(ctx, { real: STEP, game });
  }
  throw new Error('The debug start did not reach its condition.');
}

/** Flies from the orbit of a giant planet down to `altitude` with the manual controls. */
function dive(ctx: GameContext, flight: GameModule, body: BodyId, altitude: number): void {
  const { ephemeris, input } = ctx;
  input.thrust = 1;
  skipUntil(ctx, flight, 3000, ({ ship, time, environment }) => {
    const up = ship.position.clone().sub(ephemeris.position(body, time, new Vector3())).normalize();
    const velocity = ship.velocity.clone().sub(ephemeris.velocity(body, time, new Vector3()));
    ship.orientation.setFromUnitVectors(new Vector3(0, 1, 0), (velocity.length() > 500 ? velocity : up).normalize().negate());
    return environment.altitude < altitude;
  });
  input.thrust = 0;
}

/** Moves the game to `start` through the normal flight, so that the state is the same as in a real trip. */
export function goToStart(ctx: GameContext, flight: GameModule, start: Start): void {
  const { state, bus } = ctx;
  const skip = (done: (state: GameState) => boolean, scale = 3000) => skipUntil(ctx, flight, scale, done);
  const [body, place] = start.split('-') as [BodyId, string];

  state.crew = [defaultCaptain()];
  state.phase = 'launchpad';
  if (start === 'countdown') return;

  bus.send('action');
  skip((s) => s.launch.waitingFor === 'ignition');
  bus.send('action');
  if (start === 'climb') return skip((s) => s.launch.clock >= 45, 10);
  skip((s) => s.launch.waitingFor === 'separation');
  if (start === 'separation') return;

  bus.send('action');
  skip((s) => s.phase === 'space' && s.booster.landed);
  if (start === 'earth-orbit') return;

  const data = ctx.bodies[body];
  if (body !== 'earth') {
    bus.send('setTarget', { body });
    // A normal transfer to an outer planet needs too many steps.
    if (!data.hasSolidSurface) bus.send('toggleFastTravel');
    skip((s) => s.ship.referenceBody === body && s.ship.autopilot === 'orbit');
  }
  if (place === 'orbit') return;
  if (place === 'clouds') return dive(ctx, flight, body, CLOUD_ALTITUDE);
  if (place === 'floor') {
    dive(ctx, flight, body, floorAltitude(data) + 100);
    return skip(({ ship, time, environment }) => {
      const up = ship.position.clone().sub(ctx.ephemeris.position(body, time, new Vector3()));
      return ship.autopilot === 'hold' && environment.speed < 1 && up.angleTo(new Vector3(0, 1, 0).applyQuaternion(ship.orientation)) < 0.01;
    });
  }

  const morning = () => {
    state.time = nextMorning(SITES[body]!, data, ctx.ephemeris, state.time);
    flight.update(ctx, { real: STEP, game: 0 });
  };
  if (place === 'landing') {
    morning();
    bus.send('land');
    return skip((s) => s.phase === 'landing' && s.environment.altitude < 3000);
  }
  bus.send('land');
  skip((s) => s.phase === 'landed');
  if (place === 'surface' || place === 'far') morning();
  if (place === 'surface') return;
  if (place === 'far') {
    bus.send('placeCaptain', FAR_PLACE);
    bus.send('exitShip');
    return;
  }
  while (sunHeight(ctx, body) > NIGHT_HEIGHT) state.time += 3600;
  flight.update(ctx, { real: STEP, game: 0 });
}

/** Goes to the start in the `at` query parameter (default: the countdown) and shows a list of the other starts. */
export function startDebug(ctx: GameContext, flight: GameModule): void {
  const at = new URLSearchParams(location.search).get('at');
  const start = STARTS.find((s) => s === at) ?? 'countdown';
  goToStart(ctx, flight, start);
  ctx.state.timeScale = ctx.state.timeScaleTarget = 1;

  const list = document.createElement('select');
  list.setAttribute('aria-label', 'Debug start');
  list.style.cssText = `position:fixed;left:14px;top:${innerWidth < 720 ? '150px' : '50%'};z-index:10;padding:6px 8px;color:#d5d9df;background:#07080a;border:1px solid #3a3f47;font:500 11px system-ui`;
  for (const place of STARTS) list.add(new Option(`DEBUG: ${place.toUpperCase().replace('-', ' ')}`, place, false, place === start));
  list.addEventListener('change', () => location.assign(`?at=${list.value}`));
  document.body.append(list);
}
