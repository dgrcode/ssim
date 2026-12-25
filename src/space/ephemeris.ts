import { Quaternion, Vector3 } from 'three';
import type { BodyId, Ephemeris } from '../core/types';
import { lunarPosition } from './lunar';
import { MOTIONS, ROTATIONS, type Linear, type OrbitElements, type SatelliteElements } from './motion-data';

const AU = 1.495978707e11;
const DEG = Math.PI / 180;
const DAY = 86400;
const CENTURY = 36525 * DAY;
/** TT minus UTC in s. */
const TT_OFFSET = 69.184;
const OBLIQUITY = 23.4392911;
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

const at = ([value, rate]: Linear, T: number) => value + rate * T;

function keplerPosition(elements: OrbitElements, T: number, out: Vector3): Vector3 {
  const a = at(elements.semiMajorAxis, T) * AU;
  const e = at(elements.eccentricity, T);
  const i = at(elements.inclination, T) * DEG;
  const node = at(elements.ascendingNode, T) * DEG;
  const perihelion = at(elements.perihelionLongitude, T) * DEG;
  const M = ((at(elements.meanLongitude, T) % 360) * DEG - perihelion) % (2 * Math.PI);
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 6; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = perihelion - node;
  const u = x * Math.cos(w) - y * Math.sin(w);
  const v = x * Math.sin(w) + y * Math.cos(w);
  const ex = u * Math.cos(node) - v * Math.sin(node) * Math.cos(i);
  const ey = u * Math.sin(node) + v * Math.cos(node) * Math.cos(i);
  return out.set(ex, v * Math.sin(i), -ey);
}

const node = new Vector3();
const across = new Vector3();
const pole = new Vector3();

/** Turns a vector from equatorial J2000 to the world frame. */
function equatorialToWorld(v: Vector3): Vector3 {
  const cos = Math.cos(OBLIQUITY * DEG);
  const sin = Math.sin(OBLIQUITY * DEG);
  return v.set(v.x, -v.y * sin + v.z * cos, -(v.y * cos + v.z * sin));
}

/** A satellite relative to the center of its parent, in the world frame. `d` is days TT since J2000. */
function satellitePosition(elements: SatelliteElements, d: number, out: Vector3): Vector3 {
  const T = d / 36525;
  const { libration, eccentricity: e, semiMajorAxis: a } = elements;
  let longitude = elements.meanLongitude[0] + elements.meanLongitude[1] * d;
  if (libration) longitude += libration.amplitude * Math.sin(at(libration.argument, T) * DEG);
  const periapsis = at(elements.periapsisLongitude, T) * DEG;
  const ascending = at(elements.ascendingNode, T) * DEG;
  const i = elements.inclination * DEG;
  const M = ((longitude % 360) * DEG - periapsis) % (2 * Math.PI);
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 4; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = periapsis - ascending;
  const u = x * Math.cos(w) - y * Math.sin(w);
  const v = x * Math.sin(w) + y * Math.cos(w);
  const px = u * Math.cos(ascending) - v * Math.sin(ascending) * Math.cos(i);
  const py = u * Math.sin(ascending) + v * Math.cos(ascending) * Math.cos(i);
  const pz = v * Math.sin(i);

  const ra = elements.pole[0] * DEG;
  const dec = elements.pole[1] * DEG;
  node.set(-Math.sin(ra), Math.cos(ra), 0);
  pole.set(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
  across.crossVectors(pole, node);
  out.copy(node).multiplyScalar(px).addScaledVector(across, py).addScaledVector(pole, pz);
  return equatorialToWorld(out);
}

/** A moon relative to the center of its parent. */
function relativePosition(id: BodyId, T: number, out: Vector3): Vector3 {
  const motion = MOTIONS[id];
  if (motion.kind === 'orbit') return satellitePosition(motion.elements, T * 36525, out);
  return lunarPosition(T, out);
}

/** The last position of each body that orbits the Sun, and its time. */
const last = new Map<BodyId, { time: number; position: Vector3 }>();
const scratch = new Vector3();

function position(id: BodyId, time: number, out: Vector3): Vector3 {
  const motion = MOTIONS[id];
  const T = (time + TT_OFFSET) / CENTURY;
  switch (motion.kind) {
    case 'fixed':
      return out.set(0, 0, 0);
    case 'kepler': {
      let known = last.get(id);
      if (known?.time === time) return out.copy(known.position);
      keplerPosition(motion.elements, T, out);
      if (motion.companion) out.addScaledVector(relativePosition(motion.companion.id, T, scratch), -1 / (1 + motion.companion.massRatio));
      if (!known) last.set(id, (known = { time, position: new Vector3() }));
      known.time = time;
      known.position.copy(out);
      return out;
    }
    case 'lunar':
    case 'orbit': {
      position(motion.parent, time, out);
      return out.add(relativePosition(id, T, scratch));
    }
  }
}

/** Half of the time step in s for the velocity. */
const STEP = 20;
const before = new Vector3();
const turn = new Quaternion();

export const ephemeris: Ephemeris = {
  position,
  velocity(id, time, out) {
    position(id, time - STEP, before);
    return position(id, time + STEP, out).sub(before).divideScalar(2 * STEP);
  },
  orientation(id, time, out) {
    const rotation = ROTATIONS[id];
    const T = (time + TT_OFFSET) / CENTURY;
    const d = (time + TT_OFFSET) / DAY;
    const spinDays = rotation.universalTime ? time / DAY : d;
    let ra = at(rotation.poleRightAscension, T);
    let dec = at(rotation.poleDeclination, T);
    let w = rotation.meridian + ((rotation.meridianPerDay * spinDays) % 360) + (rotation.meridianPerCentury ?? 0) * T
      + (((rotation.meridianPerDaySquared ?? 0) * spinDays * spinDays) % 360);
    for (const term of rotation.terms ?? []) {
      const argument = (at(term.argument, d) % 360) * DEG;
      ra += (term.rightAscension ?? 0) * Math.sin(argument);
      dec += (term.declination ?? 0) * Math.cos(argument);
      w += (term.meridian ?? 0) * Math.sin(argument);
    }
    return out
      .setFromAxisAngle(X, -(90 + OBLIQUITY) * DEG)
      .multiply(turn.setFromAxisAngle(Z, (ra + 90) * DEG))
      .multiply(turn.setFromAxisAngle(X, (90 - dec) * DEG))
      .multiply(turn.setFromAxisAngle(Z, w * DEG))
      .multiply(turn.setFromAxisAngle(X, 90 * DEG));
  },
};
