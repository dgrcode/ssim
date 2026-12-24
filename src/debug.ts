import type { GameContext, GameModule, GameState } from './core/types';
import { defaultCaptain } from './view/crew';

/** The places where the debug page can start, in the order of a trip. */
const STARTS = ['countdown', 'climb', 'separation', 'earth-orbit', 'moon-orbit', 'moon-landing', 'moon-surface'] as const;
type Start = (typeof STARTS)[number];

const STEP = 1 / 60;
const MAX_STEPS = 60_000;

export function isDebugPage(): boolean {
  return /\/debug\/?$/.test(location.pathname);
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
  const reached = (place: Start) => STARTS.indexOf(start) <= STARTS.indexOf(place);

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

  bus.send('setTarget', { body: 'moon' });
  skip((s) => s.ship.referenceBody === 'moon' && s.ship.autopilot === 'orbit');
  if (reached('moon-orbit')) return;

  bus.send('land');
  if (start === 'moon-landing') return skip((s) => s.phase === 'landing' && s.environment.altitude < 3000);
  skip((s) => s.phase === 'landed');
}

/** Goes to the start in the `at` query parameter (default: the countdown) and shows a list of the other starts. */
export function startDebug(ctx: GameContext, flight: GameModule): void {
  const at = new URLSearchParams(location.search).get('at');
  const start = STARTS.find((s) => s === at) ?? 'countdown';
  goToStart(ctx, flight, start);
  ctx.state.timeScale = ctx.state.timeScaleTarget = 1;

  const list = document.createElement('select');
  list.setAttribute('aria-label', 'Debug start');
  list.style.cssText = 'position:fixed;left:14px;bottom:150px;z-index:10;padding:6px 8px;color:#d5d9df;background:#07080a;border:1px solid #3a3f47;font:500 11px system-ui';
  for (const place of STARTS) list.add(new Option(`DEBUG: ${place.toUpperCase().replace('-', ' ')}`, place, false, place === start));
  list.addEventListener('change', () => location.assign(`?at=${list.value}`));
  document.body.append(list);
}
