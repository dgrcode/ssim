import { MOON_IDS } from '../core/moons';
import { SITES } from '../core/sites';
import type { BodyId } from '../core/types';

/** The speed of fast travel as a fraction of the speed of light. See topic 13 in `docs/concept.md`. */
export const FAST_TRAVEL_FRACTION = 0.1;

export const SPEED_OF_LIGHT = 299792458;

export const TIME_SCALES: readonly number[] = [1, 10, 30, 100, 300, 1000, 3000];

/** Game seconds from ignition to lift-off on Earth. The booster builds up its thrust in this time. */
export const THRUST_BUILD_UP = 2.5;

/** Real seconds that the fast travel start and stop use. */
export const FAST_TRAVEL_RAMP = 4;

/** Acceleration of the autopilot transfer and of manual thrust, in m/s². */
export const TRANSFER_ACCELERATION = 9.81;
export const MANUAL_ACCELERATION = 20;

/** Manual rotation speed in rad per real second. */
export const TURN_RATE = 0.8;

/** The change of the manual rotation speed in rad/s per real second. */
export const TURN_ACCELERATION = 0.8;

/** Altitude in m of the orbit that the autopilot enters. For the Sun, see `SUN_ORBIT_RADII`. */
export const ORBIT_ALTITUDE: Partial<Record<BodyId, number>> = {
  earth: 300e3, moon: SITES.moon!.orbitAltitude, mars: SITES.mars!.orbitAltitude,
  mercury: SITES.mercury!.orbitAltitude, venus: SITES.venus!.orbitAltitude,
  jupiter: 5000e3, saturn: 6000e3, uranus: 3000e3, neptune: 3000e3,
  ...Object.fromEntries(MOON_IDS.map((id) => [id, SITES[id]!.orbitAltitude])),
};
/**
 * The period in s of an orbit that the autopilot holds with the gas jets, for a body whose gravity cannot hold the ship.
 * A body without an entry has a free orbit.
 */
export const HELD_ORBIT_PERIOD: Partial<Record<BodyId, number>> = { phobos: 1500, deimos: 1200 };
export const SUN_ORBIT_RADII = 25;
export const EARTH_PARKING_ALTITUDE = SITES.earth!.orbitAltitude;

/** Landing positions in the site frame of `sites.ts`, in m: +X east, -Z north. The Earth value is equal to `SHIP_LANDING_SPOT` in `src/vehicle/layout.ts`. */
export const SHIP_LANDING_OFFSET: Partial<Record<BodyId, readonly [number, number, number]>> = {
  earth: [-110, 0, 20],
  moon: [0, 0, 0],
  mars: [0, 0, 0],
  mercury: [0, 0, 0],
  venus: [-90, 0, 0],
  ...Object.fromEntries(MOON_IDS.map((id) => [id, [0, 0, 0]] as const)),
};

/**
 * The end of a landing through dense air. The ship stops its horizontal motion above `height` m, and then falls upright.
 * `speed` is the highest speed of the fall in m/s, and `dynamicPressure` in Pa limits the speed in the denser air below.
 */
export const DENSE_LANDING: Partial<Record<BodyId, { height: number; speed: number; dynamicPressure: number }>> = {
  venus: { height: 90e3, speed: 300, dynamicPressure: 20e3 },
  titan: { height: 120e3, speed: 250, dynamicPressure: 10e3 },
};
/** This is equal to `EARTH_LANDING_SPOT` in `src/vehicle/layout.ts`. */
export const BOOSTER_LANDING_OFFSET: readonly [number, number, number] = [110, 0, 20];

/** The times in s after ignition of the stage separation and of the orbit, for each body with a booster. */
export const LAUNCH_TIMES: Partial<Record<BodyId, { separation: number; orbit: number }>> = {
  earth: { separation: 150, orbit: 500 },
  venus: { separation: 670, orbit: 900 },
};

/** The seconds between the slowdown to 1x and a key moment. */
export const MOMENT_LEAD = 6;
