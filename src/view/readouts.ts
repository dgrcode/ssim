import type { AlertLevel, BodyData, BodyId, GameState } from '../core/types';
import { formatDistance, formatDuration, formatFarDistance, formatGravity, formatPressure, formatSpeed, formatTemperature } from './format';
import type { IconName } from './icons';

export type ReadoutId =
  | 'temperature' | 'pressure' | 'air' | 'gravity'
  | 'speed' | 'altitude' | 'distance' | 'arrival' | 'radio' | 'escape';

/** One indicator, ready to show. */
export interface Readout {
  id: ReadoutId;
  icon: IconName;
  label: string;
  value: string;
  unit: string;
  level: AlertLevel;
}

/** Returns the chemical formula with subscript digits. */
export function gasFormula(gas: string): string {
  return gas.replace(/[0-9]/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]!);
}

/** Below this pressure in Pa, a person cannot breathe air with the composition of the air on Earth. */
const MIN_BREATHABLE_PRESSURE = 50000;

const AIR = { breathable: 'BREATHABLE', unbreathable: 'NOT BREATHABLE', toxic: 'TOXIC', corrosive: 'CORROSIVE' } as const;

export function buildReadouts(state: GameState, bodies: Record<BodyId, BodyData>): Record<ReadoutId, Readout> {
  const env = state.environment;
  const air = env.atmosphere && env.altitude < env.atmosphere.top ? env.atmosphere : null;
  const make = (id: ReadoutId, icon: IconName, label: string, reading: { value: string; unit: string }, level: AlertLevel = 'normal'): Readout =>
    ({ id, icon, label, level, ...reading });
  const text = (value: string) => ({ value, unit: '' });
  const body = bodies[state.ship.referenceBody];
  const escape = Math.sqrt((2 * body.mu) / (body.radius + Math.max(env.altitude, 0)));
  return {
    temperature: make('temperature', 'temperature', 'External temp', formatTemperature(env.temperature), env.alerts.temperature),
    pressure: make('pressure', 'pressure', 'External pressure', formatPressure(env.pressure), env.alerts.pressure),
    air: make('air', 'air', 'Atmosphere', text(!air ? 'VACUUM' : env.pressure < MIN_BREATHABLE_PRESSURE && air.hazard === 'breathable' ? 'LOW PRESSURE' : AIR[air.hazard]), env.alerts.atmosphere),
    gravity: make('gravity', 'gravity', 'Local gravity', formatGravity(env.gravity)),
    speed: make('speed', 'speed', 'Velocity', formatSpeed(env.speed), env.alerts.aerodynamic),
    altitude: make('altitude', 'altitude', 'Altitude', formatDistance(state.phase === 'surface' ? state.captain.height : env.altitude)),
    distance: make(
      'distance', 'target', state.target ? `Range · ${bodies[state.target].name}` : 'Target: none',
      env.targetDistance === null ? text('—') : formatDistance(env.targetDistance),
    ),
    arrival: make('arrival', 'arrival', 'ETA', text(formatDuration(env.arrivalTime))),
    escape: make('escape', 'takeoff', env.speed < escape || state.ship.autopilot === 'orbit' ? `Speed to leave · ${body.name}` : `Leaving · ${body.name}`, formatSpeed(escape)),
    radio: make('radio', 'radio', 'Signal delay · Earth', text(formatDuration(env.radioDelay))),
  };
}

/** The gases of the air outside, or an empty list in a vacuum. */
export function outsideGases(state: GameState): { name: string; percent: string; fraction: number }[] {
  const env = state.environment;
  if (!env.atmosphere || env.altitude >= env.atmosphere.top) return [];
  return env.atmosphere.composition.slice(0, 3).map(({ gas, fraction }) => ({
    name: gasFormula(gas),
    percent: fraction < 0.01 ? `${(fraction * 100).toFixed(1)}%` : `${Math.round(fraction * 100)}%`,
    fraction,
  }));
}

export { formatFarDistance };
