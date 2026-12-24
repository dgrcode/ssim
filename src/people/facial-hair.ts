import { Vector3 } from 'three';
import type { FacialHair } from '../core/appearance';
import type { AddLock } from './hair';
import { curve, polar, smoothstep, surfacePoint, type Sdf } from './sculpt';

/** The upper edge of a beard for each azimuth, from the chin to the ear, in units of the head radius. */
const BEARD_TOP: [number, number][] = [[0, -0.63], [0.2, -0.62], [0.33, -0.46], [0.6, -0.43], [0.9, -0.32], [1.15, -0.1], [1.35, 0.08]];
const BACK_EDGE = 1.42;

/** From 0 to 1: how much a point of the face is in the area of a beard. The face points to -Z. */
export function beardArea(x: number, y: number, z: number): number {
  const azimuth = Math.abs(Math.atan2(x, -z));
  return smoothstep(0.04, -0.05, y - curve(BEARD_TOP, azimuth)) * smoothstep(BACK_EDGE, BACK_EDGE - 0.14, azimuth) * smoothstep(-1.02, -0.9, y);
}

/** From 0 to 1: how much a point of the face is in the area between the nose and the mouth. */
export function moustacheArea(x: number, y: number, z: number): number {
  if (z > -0.5) return 0;
  const across = Math.abs(x);
  const middle = -0.415 - across * across * 1.4;
  return smoothstep(0.07, 0.03, Math.abs(y - middle)) * smoothstep(0.28, 0.22, across);
}

/** The strength of the color below the hair for each style. */
export function facialShade(style: FacialHair, x: number, y: number, z: number): number {
  if (style === 'none') return 0;
  const lip = moustacheArea(x, y, z);
  if (style === 'moustache') return lip * 0.6;
  return Math.max(lip, beardArea(x, y, z)) * (style === 'beard' ? 0.8 : 0.66);
}

/** Adds the locks of a moustache or a beard. Stubble is only a color of the skin. */
export function addFacialHair(addLock: AddLock, head: Sdf, style: FacialHair, random: () => number): void {
  if (style !== 'moustache' && style !== 'beard') return;
  const vector = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();

  for (let i = 0; i < 76; i++) {
    const x = ((i + 0.5) / 76 - 0.5) * 0.42;
    const y = -0.375 - x * x * 1.2 - (i % 3) * 0.024;
    const side = x < 0 ? -1 : 1;
    addLock({
      steps: 4,
      root: surfacePoint(head, new Vector3(x, y, 0), vector(0, 0, -1), new Vector3()),
      length: 0.1 + random() * 0.035,
      lift: 0.022 + random() * 0.012,
      width: 0.02 + random() * 0.008,
      flow: () => vector(side * (0.55 + Math.abs(x) * 2), -1, 0),
    });
  }
  if (style === 'moustache') return;

  const origin = new Vector3(0, -0.08, 0);
  const total = 1500;
  for (let i = 0; i < total; i++) {
    const azimuth = ((i * 0.618034) % 1) * 2 * BACK_EDGE - BACK_EDGE;
    const p = surfacePoint(head, origin, polar(azimuth, 1.35 + ((i + 0.5) / total) * 1.25), new Vector3());
    if (beardArea(p.x, p.y, p.z) < 0.6) continue;
    const chin = smoothstep(-0.55, -0.85, p.y) * smoothstep(0.9, 0.2, Math.abs(azimuth));
    addLock({
      steps: 4,
      root: p,
      length: 0.1 + chin * 0.07 + random() * 0.04,
      lift: 0.026 + chin * 0.025 + random() * 0.015,
      width: 0.026 + random() * 0.012,
      flow: (q) => vector(q.x * 0.15 + (random() - 0.5) * 0.3, -1, -0.12),
    });
  }
}
