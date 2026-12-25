import { describe, expect, it } from 'vitest';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, SITES, VEHICLE_DIAMETER } from '../src/core/sites';
import {
  BRIDGE_DECK_HEIGHT, BRIDGE_END, BRIDGE_START, BRIDGE_WIDTH, EARTH_LANDING_SPOT, MOON_PAD_RADIUS, SHIP_DOOR_LOCAL, SHIP_DOOR_WIDTH,
  SHIP_LANDING_SPOT, TOWER_POSITION, TOWER_WIDTH, WALK_PATH,
} from '../src/vehicle/layout';
import { GROUND_LOOKS } from '../src/vehicle/grounds';
import { Group, MeshBasicMaterial } from 'three';
import { createFloodlights } from '../src/vehicle/floodlights';
import type { Materials } from '../src/vehicle/materials';
import { airFactor, legsWanted, reentryIntensity, shipRadiusAt } from '../src/vehicle/logic';
import { BOOSTER_LANDING_OFFSET, SHIP_LANDING_OFFSET } from '../src/flight/config';

const radius = VEHICLE_DIAMETER / 2;

describe('vehicle layout', () => {
  it('puts the bridge deck at the sill of the ship door on the launch mount', () => {
    expect(BRIDGE_DECK_HEIGHT).toBe(SITES.earth!.mountHeight + BOOSTER_HEIGHT + SHIP_DOOR_LOCAL.y);
    expect(BRIDGE_END.y).toBe(BRIDGE_DECK_HEIGHT);
  });

  it('goes from the tower face to the hull without a gap or an overlap', () => {
    expect(BRIDGE_START.z).toBe(TOWER_POSITION.z + TOWER_WIDTH / 2);
    expect(Math.abs(BRIDGE_END.z) - radius).toBeGreaterThanOrEqual(0);
    expect(Math.abs(BRIDGE_END.z) - radius).toBeLessThan(0.3);
    expect(BRIDGE_WIDTH).toBeGreaterThan(SHIP_DOOR_WIDTH);
  });

  it('has a level walking path that ends inside the ship', () => {
    for (const point of WALK_PATH) expect(point.y).toBe(BRIDGE_DECK_HEIGHT);
    expect(Math.abs(WALK_PATH.at(-1)!.z)).toBeLessThan(radius);
  });

  it('puts the door on the hull below the nose', () => {
    expect(Math.hypot(SHIP_DOOR_LOCAL.x, SHIP_DOOR_LOCAL.z)).toBeCloseTo(shipRadiusAt(SHIP_DOOR_LOCAL.y));
  });

  it('draws the pads where the flight module lands the vehicles', () => {
    expect([...SHIP_LANDING_OFFSET.earth!]).toEqual(SHIP_LANDING_SPOT.toArray());
    expect([...BOOSTER_LANDING_OFFSET]).toEqual(EARTH_LANDING_SPOT.toArray());
    expect(MOON_PAD_RADIUS).toBeGreaterThan(radius * 3);
  });
});

describe('vehicle logic', () => {
  it('closes the nose of the ship', () => {
    expect(shipRadiusAt(10)).toBe(radius);
    expect(shipRadiusAt(SHIP_HEIGHT)).toBe(0);
    expect(shipRadiusAt(44)).toBeLessThan(radius);
  });

  it('changes the plume from vacuum to sea level', () => {
    expect(airFactor(0)).toBe(0);
    expect(airFactor(1.225)).toBe(1);
    expect(airFactor(65)).toBe(1);
  });

  it('glows only during a fast flight through air that is not a launch', () => {
    expect(reentryIntensity('landing', 7000, 1e-3)).toBeCloseTo(1);
    expect(reentryIntensity('ascent', 7000, 1e-3)).toBe(0);
    expect(reentryIntensity('landing', 100, 1.2)).toBe(0);
    expect(reentryIntensity('space', 7000, 0)).toBe(0);
  });

  it('extends the legs only for a ship without a booster near the ground', () => {
    expect(legsWanted('landing', false, false, 100)).toBe(true);
    expect(legsWanted('landing', false, false, 5000)).toBe(false);
    expect(legsWanted('landed', false, true, 0)).toBe(true);
    expect(legsWanted('launchpad', true, true, 0)).toBe(false);
    expect(legsWanted('space', false, false, 100)).toBe(false);
  });
});

describe('ground looks', () => {
  it('keeps the ground light of the Earth and never makes the ground light weaker', () => {
    expect(GROUND_LOOKS.earth.bounce).toBe(1);
    for (const look of Object.values(GROUND_LOOKS)) expect(look.bounce).toBeGreaterThanOrEqual(1);
  });
});

describe('floodlights', () => {
  it('puts four lamps around each center, pointed down and at that center', () => {
    const material = new MeshBasicMaterial();
    const lamps = createFloodlights(new Group(), { lamp: material, gray: material } as unknown as Materials, [[-90, 0], [0, 0]]);
    expect(lamps).toHaveLength(8);
    for (const [i, { position, direction }] of lamps.entries()) {
      expect(direction.y).toBeLessThan(0);
      expect(direction.x * ((i < 4 ? -90 : 0) - position.x) + direction.z * -position.z).toBeGreaterThan(0);
    }
  });
});
