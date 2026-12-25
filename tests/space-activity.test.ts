import { describe, expect, it } from 'vitest';
import { SITES } from '../src/core/sites';
import { cloudHorizon, directionOf, elevationOf, GEYSER, IO_HOT_SPOTS, IO_PLUMES, plumeReach, plumeTop, TIGER_STRIPES, TITAN_RAIN, titanRain, TRITON_GEYSERS, type Place } from '../src/space/activity';
import { BODIES } from '../src/space/bodies';

const DEG = 180 / Math.PI;
const radius = (body: 'io' | 'enceladus') => BODIES[body].radius * 0.001;
const angle = (body: 'io' | 'enceladus', place: Place) => directionOf({ ...SITES[body]!, name: 'site' }).angleTo(directionOf(place));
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

describe('the jets of Enceladus', () => {
  it('shows the jets of the south pole above the horizon of the site', () => {
    const away = angle('enceladus', { name: 'south pole', latitude: -90, longitude: 0 });
    expect(elevationOf(radius('enceladus'), away, 250) * DEG).toBeGreaterThan(10);
    expect(elevationOf(radius('enceladus'), away, TIGER_STRIPES.top) * DEG).toBeGreaterThan(20);
    // The ground with the cracks is below the horizon.
    expect(elevationOf(radius('enceladus'), away, 0)).toBeLessThan(0);
  });
});

describe('the rain of Titan', () => {
  it('is occasional, and starts and ends without a jump', () => {
    // Lorenz (1993): drops of up to 9.5 mm fall at about 1.6 m/s.
    expect(TITAN_RAIN.speed).toBeCloseTo(1.6);
    let wet = 0;
    let last = titanRain(0);
    for (let t = 1; t <= 9000; t++) {
      const rain = titanRain(t);
      expect(Math.abs(rain - last)).toBeLessThan(0.05);
      wet += rain > 0 ? 1 : 0;
      last = rain;
    }
    expect(wet / 9000).toBeGreaterThan(0.15);
    expect(wet / 9000).toBeLessThan(0.35);
  });
});

describe('the geysers of Triton', () => {
  it('has columns of 8 km with clouds of more than 100 km in the south', () => {
    // Soderblom et al. (1990), Science 250, 410.
    expect(GEYSER.height).toBe(8);
    for (const geyser of TRITON_GEYSERS) {
      expect(geyser.tail).toBeGreaterThanOrEqual(100);
      expect(geyser.latitude).toBeLessThan(-40);
    }
  });
});
