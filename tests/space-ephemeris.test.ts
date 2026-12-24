import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dateToGameTime } from '../src/core/state';
import type { BodyId } from '../src/core/types';
import { ephemeris } from '../src/space/ephemeris';
import { lunarPosition } from '../src/space/lunar';

const DEG = Math.PI / 180;
const DAY = 86400;
const time = (iso: string) => dateToGameTime(new Date(iso));
const position = (id: BodyId, t: number) => ephemeris.position(id, t, new Vector3());
const fromTo = (a: BodyId, b: BodyId, t: number) => position(b, t).sub(position(a, t));
const toBody = (id: BodyId, t: number, world: Vector3) =>
  world.clone().applyQuaternion(ephemeris.orientation(id, t, new Quaternion()).invert()).normalize();
const latitude = (v: Vector3) => Math.asin(v.y) / DEG;
const longitude = (v: Vector3) => Math.atan2(-v.z, v.x) / DEG;

describe('ephemeris', () => {
  it('matches Meeus example 47.a', () => {
    const v = lunarPosition(-0.077221081451, new Vector3());
    const precession = (5029.0966 * -0.077221081451) / 3600;
    expect(Math.atan2(-v.z, v.x) / DEG + precession).toBeCloseTo(133.162655, 1);
    expect(Math.asin(v.y / v.length()) / DEG).toBeCloseTo(-3.229126, 1);
    expect(Math.abs(v.length() - 368409700)).toBeLessThan(100000);
  });

  it('keeps Earth between perihelion and aphelion', () => {
    let min = Infinity;
    let max = 0;
    for (let day = 0; day < 370; day++) {
      const r = position('earth', time('2026-01-01T00:00:00Z') + day * DAY).length();
      min = Math.min(min, r);
      max = Math.max(max, r);
    }
    expect(min).toBeGreaterThan(1.4705e11);
    expect(min).toBeLessThan(1.4715e11);
    expect(max).toBeGreaterThan(1.5205e11);
    expect(max).toBeLessThan(1.5215e11);
  });

  it('puts the June solstice Sun over the tropic', () => {
    const t = time('2026-06-21T08:24:00Z');
    expect(latitude(toBody('earth', t, fromTo('earth', 'sun', t)))).toBeCloseTo(23.437, 1);
  });

  it('puts the subsolar point on Greenwich at noon when the equation of time is zero', () => {
    const t = time('2026-04-15T12:00:00Z');
    expect(Math.abs(longitude(toBody('earth', t, fromTo('earth', 'sun', t))))).toBeLessThan(0.15);
  });

  it('keeps the Moon distance in range', () => {
    let min = Infinity;
    let max = 0;
    for (let day = 0; day < 800; day += 0.25) {
      const r = fromTo('earth', 'moon', time('2025-01-01T00:00:00Z') + day * DAY).length();
      min = Math.min(min, r);
      max = Math.max(max, r);
    }
    expect(min).toBeGreaterThan(3.56e8);
    expect(min).toBeLessThan(3.6e8);
    expect(max).toBeGreaterThan(4.04e8);
    expect(max).toBeLessThan(4.07e8);
  });

  it('keeps the near side toward Earth', () => {
    for (let day = 0; day < 400; day += 1.7) {
      const t = time('2026-01-01T00:00:00Z') + day * DAY;
      const earth = toBody('moon', t, fromTo('moon', 'earth', t));
      expect(Math.acos(earth.x) / DEG).toBeLessThan(11);
    }
  });

  it('has the total lunar eclipse of 2025-03-14 and the solar eclipse of 2024-04-08', () => {
    const elongation = (iso: string) => fromTo('earth', 'moon', time(iso)).angleTo(fromTo('earth', 'sun', time(iso))) / DEG;
    expect(elongation('2025-03-14T06:58:00Z')).toBeGreaterThan(179.4);
    expect(elongation('2024-04-08T18:17:00Z')).toBeLessThan(0.5);
  });

  it('puts Mars at its known distance and season', () => {
    const close = fromTo('earth', 'mars', time('2020-10-06T14:00:00Z')).length();
    expect(Math.abs(close - 6.207e10)).toBeLessThan(5e7);
    const solstice = time('2023-07-12T12:00:00Z');
    expect(latitude(toBody('mars', solstice, fromTo('mars', 'sun', solstice)))).toBeCloseTo(25.2, 0);
  });

  it('puts Mercury on the face of the Sun at the transit of 2019', () => {
    const transit = time('2019-11-11T15:20:00Z');
    expect(fromTo('earth', 'mercury', transit).angleTo(fromTo('earth', 'sun', transit)) / DEG).toBeLessThan(0.1);
  });

  it('turns Mercury three times in two orbits', () => {
    let perihelion = time('2026-01-01T00:00:00Z');
    let least = Infinity;
    for (let day = 0; day < 90; day += 0.25) {
      const t = time('2026-01-01T00:00:00Z') + day * 86400;
      const distance = fromTo('mercury', 'sun', t).length();
      if (distance < least) [least, perihelion] = [distance, t];
    }
    expect(least / 1.496e11).toBeCloseTo(0.3075, 3);
    const sun = toBody('mercury', perihelion, fromTo('mercury', 'sun', perihelion));
    // The Sun is above the longitude 0° or 180° at each perihelion.
    expect(Math.abs(Math.sin(Math.atan2(-sun.z, sun.x)))).toBeLessThan(0.03);
  });

  it('has the transit of Venus of 2012-06-06', () => {
    const t = time('2012-06-06T01:30:00Z');
    expect(fromTo('earth', 'venus', t).angleTo(fromTo('earth', 'sun', t)) / DEG).toBeLessThan(0.3);
  });

  it('turns Venus backwards, with a solar day of 117 Earth days', () => {
    const start = time('2026-01-01T00:00:00Z');
    const sunLongitude = (days: number) => longitude(toBody('venus', start + days * DAY, fromTo('venus', 'sun', start + days * DAY)));
    expect((sunLongitude(1) - sunLongitude(0) + 360) % 360).toBeCloseTo(360 / 116.75, 1);
  });

  it('gives a smooth velocity that agrees with the position', () => {
    const t = time('2026-12-23T12:00:00Z');
    for (const id of ['earth', 'moon'] as const) {
      const velocity = ephemeris.velocity(id, t, new Vector3());
      const moved = position(id, t + 1000).sub(position(id, t - 1000)).divideScalar(2000);
      expect(velocity.distanceTo(moved)).toBeLessThan(0.01);
      expect(velocity.distanceTo(ephemeris.velocity(id, t + 1, new Vector3()))).toBeLessThan(0.01);
    }
  });
});
