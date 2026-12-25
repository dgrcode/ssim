import { Vector3 } from 'three';
import { uniform } from 'three/tsl';
import { directionFromLatLon, SITES } from './sites';
import type { BodyId } from './types';

const directions = new Map(Object.values(SITES).map(({ body, latitude, longitude }) => [body, uniform(directionFromLatLon(latitude, longitude, new Vector3()))]));

/** The unit direction from the center of a body to the ground around the player, in the frame that turns with the body. The planet has the color of the ground there. */
export function groundCenter(body: BodyId) {
  const direction = directions.get(body);
  if (!direction) throw new Error(`${body} has no site`);
  return direction;
}

export function setGroundCenter(body: BodyId, direction: Vector3): void {
  directions.get(body)?.value.copy(direction);
}
