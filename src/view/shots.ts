import type { BodyData, BodyId, GameState } from '../core/types';

/**
 * The wide special views. `null` means that the normal third-person view applies.
 * `stern` looks back from the front of the ship to the booster, until the booster starts its return.
 * A launch with a booster goes through `pad`, `engine`, `aerial` and `chase`. A launch without a booster uses `track`.
 */
export type Shot = 'pad' | 'engine' | 'aerial' | 'chase' | 'track' | 'separation' | 'stern' | 'landing' | null;

/** The climb in m above the launch mount at which the next launch view starts. */
const ENGINE_RISE = 1;
const AERIAL_RISE = 150;
const CHASE_RISE = 480;
/** Above these altitudes, a launch uses the third-person view that the player can turn. */
const CHASE_ALTITUDE = 14000;
const TRACK_ALTITUDE = 700;
/** Above this altitude, a landing uses the third-person view that follows the ship. */
const LANDING_ALTITUDE = 300;

/** `rise` is the climb of the engine end above the launch mount in m. */
export function selectShot(state: Pick<GameState, 'phase' | 'launch' | 'environment' | 'booster'>, rise: number): Shot {
  const { phase, launch, environment, booster } = state;
  if (phase === 'launchpad') return 'pad';
  const separated = launch.events.some((e) => e.id === 'separation' && e.done);
  if (separated && !booster.returning && (phase === 'ascent' || phase === 'space')) return 'stern';
  if (phase === 'ascent') {
    if (launch.waitingFor === 'separation') return 'separation';
    if (separated) return null;
    if (!booster.attached) return environment.altitude < TRACK_ALTITUDE ? 'track' : null;
    if (environment.altitude < CHASE_ALTITUDE) {
      return rise < ENGINE_RISE ? 'pad' : rise < AERIAL_RISE ? 'engine' : rise < CHASE_RISE ? 'aerial' : 'chase';
    }
  }
  if (phase === 'landing' && environment.altitude < LANDING_ALTITUDE) return 'landing';
  return null;
}

const AUTOPILOT_MODES = new Set(['ascent', 'transfer', 'orbit', 'landing', 'hold']);
const FLIGHT_PHASES = new Set(['launchpad', 'ascent', 'space', 'landing', 'landed']);

/** True when the interface shows the sign that the autopilot controls the ship. */
export function showsAutopilot(state: Pick<GameState, 'phase' | 'ship'>): boolean {
  return FLIGHT_PHASES.has(state.phase) && state.ship.landedOn === null && AUTOPILOT_MODES.has(state.ship.autopilot);
}

/** True when the player can turn the ship and start its engines, and no autopilot trip is active. */
export function canFlyManually(state: Pick<GameState, 'phase' | 'ship'>): boolean {
  return state.phase === 'space' && ['orbit', 'manual', 'coast', 'hold'].includes(state.ship.autopilot);
}

/** True when fast travel applies: the target and the reference body are in different planet systems. */
export function canFastTravel(target: BodyId | null, reference: BodyId, bodies: Record<BodyId, BodyData>): boolean {
  const system = (id: BodyId) => (bodies[id].kind === 'moon' ? bodies[id].parent : id);
  return target !== null && system(target) !== system(reference);
}
