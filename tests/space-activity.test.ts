import { describe, expect, it } from 'vitest';
import { SITES } from '../src/core/sites';
import { cloudHorizon, directionOf, elevationOf, IO_HOT_SPOTS, IO_PLUMES, plumeReach, plumeTop, type Place } from '../src/space/activity';
import { BODIES } from '../src/space/bodies';

const DEG = 180 / Math.PI;
const radius = (body: 'io') => BODIES[body].radius * 0.001;
const angle = (body: 'io', place: Place) => directionOf({ ...SITES[body]!, name: 'site' }).angleTo(directionOf(place));
const plume = (name: string) => IO_PLUMES.find((p) => p.name === name)!;

describe('the volcanoes of Io', () => {
  it('has plumes with the heights of ballistic flight', () => {
    // Vent speeds of about 1 km/s at Pele and 0.55 km/s at Prometheus.
    const gravity = BODIES.io.mu / BODIES.io.radius ** 2;
    expect(1000 ** 2 / (2 * gravity) / 1000).toBeCloseTo(plume('Pele').height, -2);
    expect(550 ** 2 / (2 * gravity) / 1000).toBeCloseTo(plume('Prometheus').height, -1);
    // The deposit of Pele is about 1200 km wide.
    expect(2 * plumeReach(plume('Pele').height)).toBe(1200);
  });

  it('shows the plume of Loki above the horizon of the site', () => {
    const loki = plume('Loki');
    expect(elevationOf(radius('io'), angle('io', loki), loki.height) * DEG).toBeGreaterThan(8);
  });

  it('keeps the lava of Loki below the horizon of the site, and each vent with its spot', () => {
    for (const spot of IO_HOT_SPOTS) expect(elevationOf(radius('io'), angle('io', spot), 0), spot.name).toBeLessThan(0);
    for (const vent of IO_PLUMES) {
      const spot = IO_HOT_SPOTS.find((s) => s.name === vent.name)!;
      expect(directionOf(spot).angleTo(directionOf(vent)) * radius('io'), vent.name).toBeLessThan(200);
    }
  });

  it('draws a plume only while a part of it is above the horizon', () => {
    const R = radius('io');
    const top = (away: number) => plumeTop(300, away);
    const near = cloudHorizon(R, R + 0.002, 600, top);
    expect(near * DEG).toBeGreaterThan(30);
    expect(near * DEG).toBeLessThan(45);
    expect(cloudHorizon(R, R * 4, 600, top)).toBeGreaterThan(near + 1);
  });
});
