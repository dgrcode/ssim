import type { PerspectiveCamera } from 'three';

/** The settings of the camera in the photo mode. */
export interface Lens {
  iso: number;
  /** The f-number. A small number gives a strong blur. */
  aperture: number;
  /** The exposure time in s. */
  shutter: number;
  /** The focal length in mm for a full-frame sensor. */
  focal: number;
  /** The place of the focus slider: 0 is near, 0.5 is the subject, and 1 is infinity. */
  focus: number;
}

export type LensKey = keyof Lens;

/** The limits of each setting. */
export const LENS_RANGE: Record<LensKey, readonly [min: number, max: number]> = {
  iso: [100, 12800],
  aperture: [1.4, 16],
  shutter: [1 / 32000, 1],
  focal: [14, 200],
  focus: [0, 1],
};

/** With these settings, the picture has the same brightness as the game. */
const NEUTRAL = { iso: 100, aperture: 16, shutter: 1 / 100 };
/** Half of the height of a full-frame sensor in mm. */
const HALF_SENSOR = 12;
/** The largest focus slider value `1 / distance`, relative to the subject. */
const NEAREST = 4;
/** From this distance in m, the lens grows with the distance of the subject. */
const MACRO_DISTANCE = 1.5;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function focalOf(fov: number): number {
  return HALF_SENSOR / Math.tan((fov * Math.PI) / 360);
}

/** The vertical field of view in degrees. */
export function fovOf(focal: number): number {
  return (Math.atan(HALF_SENSOR / focal) * 360) / Math.PI;
}

/** The settings that do not change the picture of the game. */
export function neutralLens(fov: number): Lens {
  return { ...NEUTRAL, focal: clamp(focalOf(fov), ...LENS_RANGE.focal), focus: 0.5 };
}

/** The brightness of the picture relative to the game. */
export function exposureOf({ iso, aperture, shutter }: Lens): number {
  return (iso / NEUTRAL.iso) * (shutter / NEUTRAL.shutter) * (NEUTRAL.aperture / aperture) ** 2;
}

/** Changes one setting. A change of the aperture also changes the shutter, so that the brightness stays the same. */
export function changeLens(lens: Lens, key: LensKey, value: number): Lens {
  const next = { ...lens, [key]: clamp(value, ...LENS_RANGE[key]) };
  if (key === 'aperture') next.shutter = clamp(lens.shutter * (next.aperture / lens.aperture) ** 2, ...LENS_RANGE.shutter);
  return next;
}

/** The distance in m that is sharp, for a subject at `subject` m. */
export function focusDistance(focus: number, subject: number): number {
  return focus >= 1 ? Infinity : subject / (NEAREST * (1 - focus) ** 2);
}

/** The place of the focus slider for a sharp distance in m. It is the inverse of `focusDistance`, inside the limits of the slider. */
export function focusPlace(distance: number, subject: number): number {
  return clamp(1 - Math.sqrt(subject / (NEAREST * distance)), ...LENS_RANGE.focus);
}

/**
 * The radius in m of the opening of the lens. For a far subject the lens is larger than a real one, so that its blur is visible.
 * A sharp distance `focus` that is nearer than the limit of the slider makes the lens smaller again.
 */
export function lensRadius({ aperture, focal }: Lens, subject: number, focus = Infinity): number {
  return (focal / 2000 / aperture) * Math.max(1, Math.min(subject, NEAREST * focus) / MACRO_DISTANCE);
}

const fraction = (v: number) => v - Math.floor(v);

/** The steps of the sequences of points. Each use needs its own steps, or the points of two uses depend on each other and the blur shows a pattern. */
const STEPS = {
  lens: [0.7548776662466927, 0.5698402909980532],
  pixel: [Math.SQRT2 - 1, Math.sqrt(3) - 1],
  sun: [Math.sqrt(5) - 2, Math.sqrt(7) - 2],
} as const;

/** Point `i` of a sequence that fills a square evenly. The values are from 0 to 1. */
export function squarePoint(i: number, use: keyof typeof STEPS): [number, number] {
  const [x, y] = STEPS[use];
  return [fraction(0.5 + (i + 1) * x), fraction(0.5 + (i + 1) * y)];
}

/** Point `i` of a sequence that fills a disc with the radius 1 evenly. */
export function discPoint(i: number, use: keyof typeof STEPS): [number, number] {
  const [u, v] = squarePoint(i, use);
  const [a, b] = [2 * u - 1, 2 * v - 1];
  if (a === 0 && b === 0) return [0, 0];
  const wide = Math.abs(a) > Math.abs(b);
  const radius = wide ? a : b;
  const angle = wide ? (Math.PI / 4) * (b / a) : Math.PI / 2 - (Math.PI / 4) * (a / b);
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

/**
 * Moves the camera to a point of the lens, and keeps the points at `focus` m at the same place in the picture.
 * `x` and `y` are the point in m. `pixelX` and `pixelY` move the picture, in units of half of the picture.
 * The camera must be at the render origin.
 */
export function aimLens(camera: PerspectiveCamera, x: number, y: number, focus: number, pixelX = 0, pixelY = 0): void {
  camera.updateProjectionMatrix();
  camera.position.set(x, y, 0).applyQuaternion(camera.quaternion);
  const m = camera.projectionMatrix.elements;
  m[8]! -= (m[0]! * x) / focus + pixelX;
  m[9]! -= (m[5]! * y) / focus + pixelY;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/**
 * The distance in m along the view for a value of the logarithmic depth buffer.
 * It is `Infinity` for the value 1, where the picture has no object.
 */
export function distanceOfDepth(depth: number, near: number, far: number): number {
  return depth >= 1 ? Infinity : near * (far / near) ** depth;
}

/** Puts the camera back to the center of the lens. */
export function resetLens(camera: PerspectiveCamera): void {
  camera.position.set(0, 0, 0);
  camera.updateProjectionMatrix();
}
