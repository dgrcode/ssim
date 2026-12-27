import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/state';
import { SHIP_HEIGHT } from '../src/core/sites';
import type { GameContext } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { PhotoCamera, type PhotoMove } from '../src/view/photoCamera';
import { aimLens, changeLens, discPoint, distanceOfDepth, exposureOf, focalOf, focusDistance, focusPlace, fovOf, LENS_RANGE, lensRadius, neutralLens, resetLens, type LensKey } from '../src/view/photoLens';
import { formatLens, sliderPlace, sliderValue } from '../src/view/photoScreen';

describe('lens', () => {
  it('starts with the picture of the game', () => {
    const lens = neutralLens(55);
    expect(exposureOf(lens)).toBe(1);
    expect(fovOf(lens.focal)).toBeCloseTo(55);
    expect(focusDistance(lens.focus, 80)).toBeCloseTo(80);
  });

  it('gives one more stop for the double ISO and for the double time', () => {
    const lens = neutralLens(55);
    expect(exposureOf(changeLens(lens, 'iso', 200))).toBeCloseTo(2);
    expect(exposureOf(changeLens(lens, 'shutter', 1 / 50))).toBeCloseTo(2);
  });

  it('keeps the brightness when the aperture changes', () => {
    const open = changeLens(neutralLens(55), 'aperture', 1.4);
    expect(exposureOf(open)).toBeCloseTo(1);
    expect(open.shutter).toBeLessThan(1 / 10000);
    expect(lensRadius(open, 80)).toBeGreaterThan(lensRadius(neutralLens(55), 80) * 10);
  });

  it('focuses from near to infinity', () => {
    const places = [0, 0.25, 0.5, 0.75, 0.99].map((focus) => focusDistance(focus, 10));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(focusDistance(1, 10)).toBe(Infinity);
  });

  it('moves the slider to a sharp distance', () => {
    for (const place of [0, 0.3, 0.5, 0.9]) expect(focusPlace(focusDistance(place, 80), 80)).toBeCloseTo(place);
    expect(focusPlace(2, 80)).toBe(0);
    expect(focusPlace(4e8, 80)).toBeCloseTo(1, 2);
  });

  it('makes the lens smaller only for a focus nearer than the slider permits', () => {
    const lens = changeLens(neutralLens(55), 'aperture', 1.4);
    expect(lensRadius(lens, 80, focusDistance(0, 80))).toBeCloseTo(lensRadius(lens, 80));
    expect(lensRadius(lens, 80, 5)).toBeCloseTo(lensRadius(lens, 80) / 4);
  });

  it('reads distances from the logarithmic depth', () => {
    const [near, far] = [0.05, 1e14];
    for (const distance of [0.3, 80, 4e8]) expect(distanceOfDepth(Math.log(distance / near) / Math.log(far / near), near, far) / distance).toBeCloseTo(1);
    expect(distanceOfDepth(1, near, far)).toBe(Infinity);
  });

  it('converts between sliders and values', () => {
    for (const key of Object.keys(LENS_RANGE) as LensKey[]) {
      for (const place of [0, 0.3, 1]) expect(sliderPlace(key, sliderValue(key, place))).toBeCloseTo(place);
    }
    const lens = neutralLens(focalOf(50));
    expect(formatLens('iso', lens, 1)).toBe('100');
    expect(formatLens('shutter', lens, 1)).toBe('1/100 s');
    expect(formatLens('aperture', changeLens(lens, 'aperture', 1.4), 1)).toBe('f/1.4');
    expect(formatLens('focus', lens, Infinity)).toBe('∞');
  });

  it('spreads the points evenly in the disc', () => {
    for (const use of ['lens', 'sun'] as const) {
      const points = Array.from({ length: 256 }, (_, i) => discPoint(i, use));
      for (const [x, y] of points) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(points.reduce((sum, [x]) => sum + x, 0) / 256)).toBeLessThan(0.03);
      expect(points.filter(([x, y]) => Math.hypot(x, y) < Math.SQRT1_2).length / 256).toBeCloseTo(0.5, 1);
    }
  });

  it('keeps only the points at the focus distance at their place', () => {
    const camera = new PerspectiveCamera(40, 1.6, 0.05, 1e14);
    camera.quaternion.setFromAxisAngle(new Vector3(0.3, 0.9, 0.1).normalize(), 0.8);
    const screen = (depth: number) => {
      camera.updateMatrixWorld();
      return new Vector3(1, 0.5, -depth).applyQuaternion(camera.quaternion).project(camera);
    };
    resetLens(camera);
    const [sharp, far] = [screen(10), screen(1000)];
    aimLens(camera, 0.3, -0.2, 10);
    expect(screen(10).x).toBeCloseTo(sharp.x);
    expect(screen(10).y).toBeCloseTo(sharp.y);
    expect(Math.abs(screen(1000).x - far.x)).toBeGreaterThan(0.01);
    aimLens(camera, 0, 0, Infinity, 0.25, -0.5);
    expect(screen(10).x).toBeCloseTo(sharp.x + 0.25);
    expect(screen(10).y).toBeCloseTo(sharp.y - 0.5);
    resetLens(camera);
    expect(screen(10).x).toBeCloseTo(sharp.x);
  });
});

describe('photo camera', () => {
  const still: PhotoMove = { turnX: 0, turnY: 0, right: 0, forward: 0, roll: 0, zoom: 0, inPlace: false };
  const setup = (phase: 'space' | 'landed') => {
    const state = createState(8.5e8);
    state.phase = phase;
    const up = new Vector3(1, 0, 0);
    state.ship.position.copy(ephemeris.position('earth', state.time, new Vector3())).addScaledVector(up, BODIES.earth.radius + 1e6);
    state.ship.orientation.setFromUnitVectors(new Vector3(0, 1, 0), up);
    state.booster.attached = false;
    const camera = new PerspectiveCamera(55, 1.6, 0.05, 1e14);
    const middle = state.ship.position.clone().addScaledVector(up, SHIP_HEIGHT / 2);
    camera.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2);
    const cameraPosition = middle.clone().add(new Vector3(0, 0, 80));
    const ctx = { state, camera, cameraPosition, ephemeris, bodies: BODIES, groundClearance: null } as unknown as GameContext;
    const photo = new PhotoCamera();
    photo.enter(ctx, false);
    return { ctx, photo, middle, move: (change: Partial<PhotoMove>, seconds = 0.1) => photo.update(ctx, { ...still, ...change }, seconds, () => {}) };
  };

  it('starts at the present picture', () => {
    const { ctx, move, photo } = setup('space');
    const [position, rotation] = [ctx.cameraPosition.clone(), ctx.camera.quaternion.clone()];
    move({});
    expect(ctx.cameraPosition.distanceTo(position)).toBeLessThan(1e-3);
    expect(ctx.camera.quaternion.angleTo(rotation)).toBeLessThan(1e-6);
    expect(photo.distance).toBeCloseTo(80, 2);
  });

  it('turns around the ship and keeps it in the middle', () => {
    const { ctx, move, middle } = setup('space');
    for (let i = 0; i < 20; i++) move({ turnX: 0.1, turnY: 0.02 });
    expect(ctx.cameraPosition.distanceTo(middle)).toBeCloseTo(80, 2);
    const ahead = new Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
    expect(ahead.angleTo(middle.clone().sub(ctx.cameraPosition))).toBeLessThan(1e-3);
  });

  it('does not enter the hull and does not go too far away', () => {
    const { ctx, move, middle } = setup('space');
    for (let i = 0; i < 200; i++) move({ forward: 1 });
    expect(ctx.cameraPosition.distanceTo(middle)).toBeGreaterThan(4);
    for (let i = 0; i < 400; i++) move({ zoom: 100 });
    expect(ctx.cameraPosition.distanceTo(middle)).toBeCloseTo(2700, 0);
  });

  it('does not turn over above the ground', () => {
    const { ctx, move } = setup('landed');
    for (let i = 0; i < 100; i++) move({ turnY: 0.1 });
    expect(new Vector3(0, 1, 0).applyQuaternion(ctx.camera.quaternion).x).toBeGreaterThan(0);
  });

  it('only turns inside the cabin', () => {
    const { ctx, photo } = setup('space');
    photo.enter(ctx, true);
    const position = ctx.cameraPosition.clone();
    const rotation = new Quaternion().copy(ctx.camera.quaternion);
    photo.update(ctx, { ...still, turnX: 0.5, forward: 1, zoom: 500 }, 0.1, () => {});
    expect(ctx.cameraPosition.distanceTo(position)).toBe(0);
    expect(ctx.camera.quaternion.angleTo(rotation)).toBeCloseTo(0.5);
  });
});
