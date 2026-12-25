import { airFactor, windForce } from '../core/air';
import type { AlertLevel, GamePhase, ViewMode } from '../core/types';

export interface MixInput {
  phase: GamePhase;
  view: ViewMode;
  /** External air density in kg/m³. */
  density: number;
  /** Speed in m/s relative to the air. */
  speed: number;
  /** The largest engine output of the ship and the booster, from 0 to 1. */
  throttle: number;
  /** Distance in m from the camera to the ship. */
  distance: number;
  fastTravel: number;
  /** The speed of the quad in m/s, or `null` when nobody drives it. */
  quad: number | null;
  /** The output of the jetpack, from 0 to 1. */
  jets: number;
}

/** Levels are from 0 to 1. */
export interface Mix {
  /** `cabin`: the player is in the cockpit. `helmet`: the player walks in first-person view. */
  ear: 'outside' | 'cabin' | 'helmet';
  engine: number;
  /** Low-pass frequency in Hz of the engine. */
  engineTone: number;
  crackle: number;
  wind: number;
  /** Low-pass frequency in Hz of the wind. */
  windTone: number;
  /** The cockpit hum. */
  hum: number;
  breathing: number;
  /** The electric motors of the quad. A rider hears them through the seat and the suit. */
  motor: number;
  /** The pitch of the motors in Hz. */
  motorTone: number;
  /** The music of the crew selection. */
  music: number;
  /** The level of sounds of objects, such as separation, thumps, and footsteps. */
  world: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function distanceFactor(distance: number): number {
  return 1 / (1 + Math.max(0, distance - 80) / 350);
}

export function earOf(phase: GamePhase, view: ViewMode): Mix['ear'] {
  if (view !== 'first-person' || phase === 'crew' || phase === 'boarding') return 'outside';
  return phase === 'surface' ? 'helmet' : 'cabin';
}

export function computeMix(input: MixInput): Mix {
  const { phase, view, density, speed, throttle, distance, fastTravel, quad, jets } = input;
  const ear = earOf(phase, view);
  const mix: Mix = { ear, engine: 0, engineTone: 200, crackle: 0, wind: 0, windTone: 600, hum: 0, breathing: 0, motor: 0, motorTone: 60, music: 0, world: 0 };
  if (phase === 'crew') return { ...mix, music: 1 };

  const air = airFactor(density);
  const power = Math.sqrt(clamp(throttle));
  const near = distanceFactor(distance);
  const aero = windForce(density, speed);
  const breeze = phase === 'surface' || phase === 'landed' || phase === 'launchpad' || phase === 'boarding' ? 0.14 * air : 0;

  if (ear === 'cabin') {
    mix.engine = power * (0.6 + 0.25 * air);
    mix.engineTone = 260 + 140 * air;
    mix.crackle = power * 0.12 * air;
    mix.wind = aero * 0.55;
    mix.windTone = 500;
    mix.hum = 0.35 + 0.4 * clamp(fastTravel);
    mix.world = 0.6;
  } else if (ear === 'helmet') {
    mix.engine = power * air * near * 0.5;
    mix.engineTone = 350;
    mix.wind = breeze * 0.4;
    mix.windTone = 350;
    mix.breathing = 1;
    mix.world = 0.75;
    // The pack is on the back of the player, so its sound comes through the suit also in a vacuum.
    const pack = Math.sqrt(clamp(jets));
    mix.engine = Math.max(mix.engine, pack * 0.32);
    mix.engineTone = pack > 0.05 ? 520 : mix.engineTone;
    mix.crackle = pack * 0.12;
    mix.wind = Math.max(mix.wind, aero * 1.6);
    if (quad !== null) {
      mix.motor = 0.35 + 0.65 * clamp(quad / 8);
      mix.motorTone = 55 + quad * 21;
    }
  } else {
    mix.engine = power * air * near;
    mix.engineTone = 140 + 2200 * near * near * air;
    mix.crackle = power * air * near * near;
    const pack = Math.sqrt(clamp(jets)) * air;
    if (pack * 0.4 > mix.engine) [mix.engine, mix.engineTone, mix.crackle] = [pack * 0.4, 1500, Math.max(mix.crackle, pack * 0.3)];
    mix.wind = Math.max(breeze, aero * air ** 0.3 * near);
    mix.windTone = 500 + 2000 * aero;
    mix.world = air;
  }
  return mix;
}

const RANK: Record<AlertLevel, number> = { normal: 0, warning: 1, critical: 2, failure: 3 };

/** The rank of the highest new alert, or 0 if no alert became worse. */
export function raisedAlert(before: Record<string, AlertLevel>, after: Record<string, AlertLevel>): number {
  let raised = 0;
  for (const key of Object.keys(after)) {
    const rank = RANK[after[key]!];
    if (rank > RANK[before[key] ?? 'normal']) raised = Math.max(raised, rank);
  }
  return raised;
}

/** The countdown second that starts between two clock readings, or `null`. */
export function countdownBeat(before: number, after: number): number | null {
  if (after <= before || after - before > 1.5 || before >= 0) return null;
  if (before <= -10) return 10;
  const second = Math.floor(after + 1e-6);
  return second > Math.floor(before + 1e-6) && second >= -9 && second <= 0 ? Math.abs(second) : null;
}
