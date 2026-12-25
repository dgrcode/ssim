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

/** A site on a moon or on Pluto. The ship leaves without a booster. The planet of a moon is visible from each site. */
function smallSite(body: BodyId, name: string, latitude: number, longitude: number, orbitAltitude: number): Site {
  return { body, name: `${name} launch site`, latitude, longitude, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude };
}

export const SITES: Partial<Record<BodyId, Site>> = {
  earth: { body: 'earth', name: 'Earth launch site', latitude: 25.997, longitude: -97.157, flatRadius: 1500, usesBooster: true, mountHeight: 20, orbitAltitude: 200e3 },
  moon: { body: 'moon', name: 'Moon launch site', latitude: 0.9, longitude: 23, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 100e3 },
  mercury: { body: 'mercury', name: 'Mercury launch site', latitude: 19, longitude: 167, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 150e3 },
  venus: { body: 'venus', name: 'Venus launch site', latitude: -7.5, longitude: -57, flatRadius: 600, usesBooster: true, mountHeight: 6, orbitAltitude: 250e3 },
  mars: { body: 'mars', name: 'Mars launch site', latitude: 18.4, longitude: 77.5, flatRadius: 600, usesBooster: false, mountHeight: 0, orbitAltitude: 250e3 },
  pluto: smallSite('pluto', 'Pluto', 10, 172, 100e3),
  phobos: smallSite('phobos', 'Phobos', 8, 55, 5e3),
  deimos: smallSite('deimos', 'Deimos', -6, 58, 4e3),
  io: smallSite('io', 'Io', 12, 66, 100e3),
  europa: smallSite('europa', 'Europa', -10, 62, 100e3),
  ganymede: smallSite('ganymede', 'Ganymede', 14, -64, 100e3),
  callisto: smallSite('callisto', 'Callisto', 8, 60, 100e3),
  mimas: smallSite('mimas', 'Mimas', 16, 63, 30e3),
  enceladus: smallSite('enceladus', 'Enceladus', -42, 40, 50e3),
  tethys: smallSite('tethys', 'Tethys', 14, -62, 60e3),
  dione: smallSite('dione', 'Dione', 18, 60, 60e3),
  rhea: smallSite('rhea', 'Rhea', 12, -66, 80e3),
  titan: smallSite('titan', 'Titan', 10, 60, 1200e3),
  iapetus: smallSite('iapetus', 'Iapetus', 16, 14, 80e3),
  miranda: smallSite('miranda', 'Miranda', 22, 64, 30e3),
  ariel: smallSite('ariel', 'Ariel', 22, 62, 60e3),
  umbriel: smallSite('umbriel', 'Umbriel', 22, -62, 60e3),
  titania: smallSite('titania', 'Titania', 22, 60, 80e3),
  oberon: smallSite('oberon', 'Oberon', 22, -60, 80e3),
  triton: smallSite('triton', 'Triton', 12, 62, 100e3),
  charon: smallSite('charon', 'Charon', 6, 58, 60e3),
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

/** The frame of the ground at a place that is far from the center of the site. */
export interface GroundFrame extends SiteFrame {
  /** The point below which the ground is level, in the world frame. `origin` is the zero point of the map. */
  center: Vector3;
}

/**
 * The frame in which the ground is level at the map position (`x`, `z`), in m to the east and to the south of the site.
 * The map keeps the distance and the direction from the site. The axes stay parallel to the site axes along the way.
 * With (0, 0), it is the same as `siteFrame`.
 */
export function groundFrame(site: Site, body: BodyData, ephemeris: Ephemeris, time: number, x: number, z: number): GroundFrame {
  const home = siteFrame(site, body, ephemeris, time);
  const distance = Math.hypot(x, z);
  if (distance === 0) return { ...home, center: home.origin.clone() };
  const middle = ephemeris.position(site.body, time, new Vector3());
  const axis = new Vector3(z / distance, 0, -x / distance).applyQuaternion(home.orientation);
  const tilt = new Quaternion().setFromAxisAngle(axis, distance / body.radius);
  const orientation = tilt.clone().multiply(home.orientation);
  const placeAt = (t: number) => {
    const spin = ephemeris.orientation(site.body, t, new Quaternion()).multiply(ephemeris.orientation(site.body, time, new Quaternion()).invert());
    return home.origin.clone().sub(middle).applyQuaternion(tilt).applyQuaternion(spin);
  };
  const velocity = placeAt(time + 0.5).sub(placeAt(time - 0.5)).add(ephemeris.velocity(site.body, time, new Vector3()));
  const center = placeAt(time).add(middle);
  const origin = center.clone().sub(new Vector3(x, 0, z).applyQuaternion(orientation));
  return { origin, center, orientation, velocity };
}
