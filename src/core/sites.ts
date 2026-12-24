import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BodyData, BodyId, Ephemeris } from './types';

/** A launch and landing site. The ground is flat at the mean radius of the body within `flatRadius`. */
export interface Site {
  body: BodyId;
  name: string;
  latitude: number;
  longitude: number;
  flatRadius: number;
  /** True when the ship needs a booster to leave this body. */
  usesBooster: boolean;
  /** Height in m of the engine end of the lowest stage above the ground. */
  mountHeight: number;
  /** Altitude in m of the orbit after a launch. */
  orbitAltitude: number;
}

export const SITES: Partial<Record<BodyId, Site>> = {
  earth: { body: 'earth', name: 'Earth launch site', latitude: 25.997, longitude: -97.157, flatRadius: 1500, usesBooster: true, mountHeight: 20, orbitAltitude: 200e3 },
  moon: { body: 'moon', name: 'Moon launch site', latitude: 0.9, longitude: 23, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 100e3 },
  mercury: { body: 'mercury', name: 'Mercury launch site', latitude: 19, longitude: 167, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 150e3 },
  venus: { body: 'venus', name: 'Venus launch site', latitude: -7.5, longitude: -57, flatRadius: 600, usesBooster: true, mountHeight: 6, orbitAltitude: 250e3 },
  mars: { body: 'mars', name: 'Mars launch site', latitude: 18.4, longitude: 77.5, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 250e3 },
};

export const SHIP_HEIGHT = 52;
export const BOOSTER_HEIGHT = 71;
export const VEHICLE_DIAMETER = 9;

/** The body-fixed unit direction of a latitude and a longitude in degrees. */
export function directionFromLatLon(latitude: number, longitude: number, out: Vector3): Vector3 {
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
}

export interface SiteFrame {
  /** Ground level at the center of the site, in the world frame. */
  origin: Vector3;
  /** Rotation from the site frame to the world frame. Site axes: +X east, +Y up, -Z north. */
  orientation: Quaternion;
  /** World velocity of the ground, with the rotation of the body. */
  velocity: Vector3;
}

export function siteFrame(site: Site, body: BodyData, ephemeris: Ephemeris, time: number): SiteFrame {
  const groundAt = (t: number) =>
    directionFromLatLon(site.latitude, site.longitude, new Vector3())
      .multiplyScalar(body.radius)
      .applyQuaternion(ephemeris.orientation(site.body, t, new Quaternion()));

  const spin = ephemeris.orientation(site.body, time, new Quaternion());
  const relative = groundAt(time);
  const up = relative.clone().normalize();
  const pole = new Vector3(0, 1, 0).applyQuaternion(spin);
  const east = pole.cross(up).normalize();
  const south = new Vector3().crossVectors(east, up);
  const orientation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(east, up, south));

  const velocity = groundAt(time + 0.5).sub(groundAt(time - 0.5)).add(ephemeris.velocity(site.body, time, new Vector3()));
  const origin = relative.add(ephemeris.position(site.body, time, new Vector3()));
  return { origin, orientation, velocity };
}
