/** The floodlights of a base without the Earth tower, in site frame coordinates. */
import { Group, Vector3 } from 'three';
import type { Lamp } from '../core/lamps';
import { Beams, box } from './geometry';
import type { Materials } from './materials';

/** The height of a floodlight above the ground, and its horizontal distance from the center of the area that it lights. */
const HEIGHT = 18;
const DISTANCE = 32;
/** The height of the point at which each floodlight points. */
const AIM = 8;

/** Adds four masts around each center `[x, z]`. The result has one lamp for each mast, with no power. */
export function createFloodlights(group: Group, materials: Materials, centers: readonly (readonly [number, number])[]): Lamp[] {
  const masts = new Beams();
  const lamps = centers.flatMap(([cx, cz]) => [1, 3, 5, 7].map((eighth): Lamp => {
    const angle = (eighth * Math.PI) / 4;
    const position = new Vector3(cx + Math.sin(angle) * DISTANCE, HEIGHT, cz + Math.cos(angle) * DISTANCE);
    masts.add([position.x, 0, position.z], [position.x, HEIGHT, position.z], 0.35);
    box(group, materials.lamp, [1.4, 0.7, 0.5], position.x, HEIGHT, position.z).rotation.y = angle;
    return { position, direction: new Vector3(cx, AIM, cz).sub(position).normalize(), power: 0, reach: 30 };
  }));
  masts.build(group, materials.gray);
  return lamps;
}
