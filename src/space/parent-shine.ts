/** The light that the planet of a moon reflects to the moon, and the part of the sunlight that the planet lets through. */
import { Vector3 } from 'three';
import { discVisibility } from '../core/discVisibility';
import type { BodyId, Ephemeris } from '../core/types';
import { BODIES } from './bodies';

/** The part of a disc of light that a sphere reflects at the phase angle `angle` in radians, from 0 to 1. */
const phaseOf = (angle: number) => (Math.sin(angle) + (Math.PI - angle) * Math.cos(angle)) / Math.PI;

/**
 * The light of the full planet on a surface that faces it, relative to the sunlight there.
 * `albedo` is the mean part of the light that the planet reflects.
 */
export const shineRatio = (albedo: number, radius: number, distance: number, angle: number) => albedo * (radius / distance) ** 2 * phaseOf(angle);

/** The strength that the game shows for a ratio of `shineRatio`: weak light is stronger, as for eyes that are used to the dark. */
export const shownShine = (ratio: number) => 0.3 * Math.sqrt(ratio);

/** The visible fraction of the Sun from the center of a moon, behind its planet. */
export function sunBehindParent(ephemeris: Ephemeris, id: BodyId, time: number): number {
  const parent = BODIES[id].parent!;
  const moon = ephemeris.position(id, time, new Vector3());
  const toParent = ephemeris.position(parent, time, new Vector3()).sub(moon);
  const toSun = moon.clone().negate();
  const distance = toParent.length();
  return discVisibility(toParent.angleTo(toSun), Math.asin(Math.min(BODIES[parent].radius / distance, 1)), Math.asin(BODIES.sun.radius / toSun.length()));
}
