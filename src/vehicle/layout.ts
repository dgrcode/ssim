/**
 * The positions that the people module shares with the vehicle module.
 *
 * Site frame: see `SiteFrame` in `src/core/sites.ts`. +X is east, +Y is up, and -Z is north.
 * The site positions in this file apply to the Earth site when the ship orientation is equal to the site orientation.
 */
import { Vector3 } from 'three';
import { BOOSTER_HEIGHT, SITES, VEHICLE_DIAMETER } from '../core/sites';

const RADIUS = VEHICLE_DIAMETER / 2;

/** The center of the sill of the crew door, in ship local axes. The door is on the steel side (local -Z). */
export const SHIP_DOOR_LOCAL = new Vector3(0, 31, -RADIUS);

export const SHIP_DOOR_WIDTH = 1.8;
export const SHIP_DOOR_HEIGHT = 2.6;

/** The height of the bridge walking surface above the ground of the Earth site. */
export const BRIDGE_DECK_HEIGHT = SITES.earth!.mountHeight + BOOSTER_HEIGHT + SHIP_DOOR_LOCAL.y;

/** The center of the tower at ground level. */
export const TOWER_POSITION = new Vector3(0, 0, -24);
export const TOWER_WIDTH = 11;

/** The end of the bridge at the tower, on the walking surface. */
export const BRIDGE_START = new Vector3(0, BRIDGE_DECK_HEIGHT, TOWER_POSITION.z + TOWER_WIDTH / 2);

/** The end of the bridge at the ship door, on the walking surface. */
export const BRIDGE_END = new Vector3(0, BRIDGE_DECK_HEIGHT, -RADIUS - 0.15);

/** The clear width of the walking surface between the hand rails. */
export const BRIDGE_WIDTH = 2.4;

/** The walking path from the tower elevator to the inside of the ship, on the walking surface. */
export const WALK_PATH: readonly Vector3[] = [
  new Vector3(0, BRIDGE_DECK_HEIGHT, TOWER_POSITION.z),
  BRIDGE_START,
  BRIDGE_END,
  new Vector3(0, BRIDGE_DECK_HEIGHT, -RADIUS + 1.5),
];

/** The center of the ship landing spot of the Earth site, at ground level. */
export const SHIP_LANDING_SPOT = new Vector3(-110, 0, 20);

/** The center of the booster landing spot of the Earth site, at ground level. */
export const EARTH_LANDING_SPOT = new Vector3(110, 0, 20);

/** The east coordinate of the ship landing spot of the Venus site. The booster waits at the site origin. */
export const SHIP_LANDING_OFFSET = -90;

/** The radius of the Moon landing pad. The pad center is the site origin. */
export const MOON_PAD_RADIUS = 35;
