/** Pure functions for the shape of the vehicle and for the state of its effects. */
import { SHIP_HEIGHT, VEHICLE_DIAMETER } from '../core/sites';
import type { GamePhase } from '../core/types';

export const HULL_RADIUS = VEHICLE_DIAMETER / 2;
export const NOSE_BASE = 36;

/** The radius of the ship hull at a height above the ship origin. */
export function shipRadiusAt(y: number): number {
  if (y <= NOSE_BASE) return HULL_RADIUS;
  const t = Math.min((y - NOSE_BASE) / (SHIP_HEIGHT - NOSE_BASE), 1);
  return HULL_RADIUS * Math.pow(Math.max(1 - Math.pow(t, 1.9), 0), 0.72);
}

export function clamp01(x: number): number {
  return Math.min(Math.max(x, 0), 1);
}

export function smooth(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** From 0 (vacuum) to 1 (dense air at sea level or more). It controls the plume shape. */
export function airFactor(density: number): number {
  return Math.pow(clamp01(density / 1.225), 0.35);
}

/** The strength of the reentry glow from 0 to 1. `speed` is in m/s, `density` in kg/m³. */
export function reentryIntensity(phase: GamePhase, speed: number, density: number): number {
  if (phase === 'ascent' || phase === 'launchpad' || density <= 0) return 0;
  return smooth(1500, 6000, speed) * smooth(-6, -3.2, Math.log10(density));
}

/** True when the landing legs must be out. */
export function legsWanted(phase: GamePhase, attached: boolean, landed: boolean, altitude: number): boolean {
  if (attached) return false;
  return landed || (phase === 'landing' && altitude < 600);
}

export function doorWanted(phase: GamePhase): boolean {
  return phase === 'crew' || phase === 'boarding' || phase === 'landed' || phase === 'surface';
}

/** Moves `value` to `target` at a constant rate. */
export function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(value + step, target) : Math.max(value - step, target);
}
