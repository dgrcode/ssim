import { Vector3 } from 'three';
import { SITES, siteFrame } from './core/sites';
import { nextMorning } from './core/startTime';
import type { BodyId, GameContext, GameModule, GameState } from './core/types';
import { defaultCaptain } from './view/crew';

/** The planets with an orbit start, a landing start, and a surface start. */
const PLANETS = ['mercury', 'venus', 'mars'] as const;
/** The planets without a ground. They have only an orbit start. */
const GIANTS = ['jupiter', 'saturn', 'uranus', 'neptune'] as const;

/** The places where the debug page can start, in the order of a trip. */
const STARTS = ['countdown', 'climb', 'separation', 'earth-orbit', 'moon-orbit', 'moon-landing', 'moon-surface', 'moon-night'] as const;
type Start = (typeof STARTS)[number] | `${(typeof PLANETS)[number]}-${'orbit' | 'landing' | 'surface'}` | `${(typeof GIANTS)[number]}-orbit`;

const ALL_STARTS: readonly Start[] = [...STARTS, ...PLANETS.flatMap((planet) => [`${planet}-orbit`, `${planet}-landing`, `${planet}-surface`] as const), ...GIANTS.map((planet) => `${planet}-orbit` as const)];

const STEP = 1 / 60;
/** The night start waits until `sunHeight` is less than this value. */
const NIGHT_HEIGHT = -0.3;
const MAX_STEPS = 60_000;

export function isDebugPage(): boolean {
  return /\/debug\/?$/.test(location.pathname);
}

/** The sine of the angle of the Sun above the horizon of the Moon site. */
function sunHeight({ state, bodies, ephemeris }: GameContext): number {
  const { origin, orientation } = siteFrame(SITES.moon!, bodies.moon, ephemeris, state.time);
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

/** Moves the game to `start` through the normal flight, so that the state is the same as in a real trip. */
export function goToStart(ctx: GameContext, flight: GameModule, start: Start): void {
  const { state, bus } = ctx;
  const skip = (done: (state: GameState) => boolean, scale = 3000) => skipUntil(ctx, flight, scale, done);
  const reached = (place: Start) => ALL_STARTS.indexOf(start) <= ALL_STARTS.indexOf(place);

  state.crew = [defaultCaptain()];
  state.phase = 'launchpad';
  if (reached('countdown')) return;

  bus.send('action');
  skip((s) => s.launch.waitingFor === 'ignition');
  bus.send('action');
  if (start === 'climb') return skip((s) => s.launch.clock >= 45, 10);
  skip((s) => s.launch.waitingFor === 'separation');
  if (reached('separation')) return;

  bus.send('action');
  skip((s) => s.phase === 'space' && s.booster.landed);
  if (reached('earth-orbit')) return;

  const [planet, place] = start.split('-') as [BodyId, string];
  if (([...PLANETS, ...GIANTS] as readonly BodyId[]).includes(planet)) {
    bus.send('setTarget', { body: planet });
    // A normal transfer to an outer planet needs too many steps.
    if (!ctx.bodies[planet].hasSolidSurface) bus.send('toggleFastTravel');
    skip((s) => s.ship.referenceBody === planet && s.ship.autopilot === 'orbit');
    if (place === 'orbit') return;
    bus.send('land');
    if (place === 'landing') return skip((s) => s.phase === 'landing' && s.environment.altitude < 3000);
    skip((s) => s.phase === 'landed');
    state.time = nextMorning(SITES[planet]!, ctx.bodies[planet], ctx.ephemeris, state.time);
    flight.update(ctx, { real: STEP, game: 0 });
    return;
  }

  bus.send('setTarget', { body: 'moon' });
  skip((s) => s.ship.referenceBody === 'moon' && s.ship.autopilot === 'orbit');
  if (reached('moon-orbit')) return;

  bus.send('land');
  if (start === 'moon-landing') return skip((s) => s.phase === 'landing' && s.environment.altitude < 3000);
  skip((s) => s.phase === 'landed');
  if (reached('moon-surface')) return;

  while (sunHeight(ctx) > NIGHT_HEIGHT) state.time += 3600;
  flight.update(ctx, { real: STEP, game: 0 });
}

/** Goes to the start in the `at` query parameter (default: the countdown) and shows a list of the other starts. */
export function startDebug(ctx: GameContext, flight: GameModule): void {
  const at = new URLSearchParams(location.search).get('at');
  const start = ALL_STARTS.find((s) => s === at) ?? 'countdown';
  goToStart(ctx, flight, start);
  ctx.state.timeScale = ctx.state.timeScaleTarget = 1;

  const list = document.createElement('select');
  list.setAttribute('aria-label', 'Debug start');
  list.style.cssText = 'position:fixed;left:14px;top:50%;z-index:10;padding:6px 8px;color:#d5d9df;background:#07080a;border:1px solid #3a3f47;font:500 11px system-ui';
  for (const place of ALL_STARTS) list.add(new Option(`DEBUG: ${place.toUpperCase().replace('-', ' ')}`, place, false, place === start));
  list.addEventListener('change', () => location.assign(`?at=${list.value}`));
  document.body.append(list);
}
