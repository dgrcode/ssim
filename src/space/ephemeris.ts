import { Quaternion, Vector3 } from 'three';
import type { BodyId, Ephemeris } from '../core/types';
import { lunarPosition } from './lunar';
import { MOTIONS, ROTATIONS, type Linear, type OrbitElements } from './motion-data';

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

const scratch = new Vector3();

function position(id: BodyId, time: number, out: Vector3): Vector3 {
  const motion = MOTIONS[id];
  const T = (time + TT_OFFSET) / CENTURY;
  switch (motion.kind) {
    case 'fixed':
      return out.set(0, 0, 0);
    case 'kepler': {
      keplerPosition(motion.elements, T, out);
      if (!motion.companion) return out;
      return out.addScaledVector(lunarPosition(T, scratch), -1 / (1 + motion.companion.massRatio));
    }
    case 'lunar':
      return position(motion.parent, time, out).add(lunarPosition(T, scratch));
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
    let w = rotation.meridian + ((rotation.meridianPerDay * spinDays) % 360) + (rotation.meridianPerCentury ?? 0) * T;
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
