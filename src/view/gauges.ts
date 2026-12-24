/** The round instruments of the ship, as SVG content for a view box of 120 by 120. */
import { Quaternion, Vector3 } from 'three';
import type { Nozzle } from '../core/nozzles';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, VEHICLE_DIAMETER } from '../core/sites';
import type { AlertLevel } from '../core/types';
import type { Reading } from './format';

const CENTER = 60;
const RADIUS = 55;
/** The angle in rad from the top to each end of a dial. */
const REACH = (Math.PI * 2) / 3;
/** The throttle at which all engines run. A lower throttle needs only the inner engines. */
const ALL_ENGINES = 0.5;

type Point = readonly [number, number];

const on = (angle: number, radius = RADIUS): Point => [CENTER + Math.sin(angle) * radius, CENTER - Math.cos(angle) * radius];
const at = ([x, y]: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;

/** An arc with a gap at the bottom. `part` is the bright part from the left end, from 0 to 1. */
export function dialArc(part: number): string {
  const end = -REACH + 2 * REACH * Math.min(1, Math.max(0, part));
  const arc = (to: number) => `M${at(on(-REACH))}A${RADIUS} ${RADIUS} 0 ${to + REACH > Math.PI ? 1 : 0} 1 ${at(on(to))}`;
  return `<path class="dial" d="${arc(REACH)}"/>${part > 0.002 ? `<path class="fill" d="${arc(end)}"/>` : ''}<path class="needle" d="M${at(on(end, RADIUS - 6))}L${at(on(end, RADIUS + 3))}"/>`;
}

/** A dial with a number. `part` is the value as a part of the full dial. */
export function valueDial(label: string, { value, unit }: Reading, part: number, level: AlertLevel = 'normal'): string {
  return `<circle class="face" cx="60" cy="60" r="55"/><g class="${level}">${dialArc(part)}
    <text class="name" x="60" y="40">${label}</text><text class="value" x="60" y="70" style="font-size:${value.length > 6 ? Math.round(150 / value.length + 2) : 25}px">${value}</text><text class="name" x="60" y="88">${unit.toUpperCase()}</text></g>`;
}

/** The number of engines that run, from the inner to the outer engines. */
export function runningEngines(count: number, throttle: number): number {
  return Math.round(count * Math.min(1, Math.max(0, throttle) / ALL_ENGINES));
}

/** The engines of the active stage. `fuel` is the remaining part, or `null` for a stage without a limit. */
export function engineDial(nozzles: readonly Nozzle[], throttle: number, fuel: number | null): string {
  const lit = runningEngines(nozzles.length, throttle);
  const byDistance = [...nozzles].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const scale = 9.6;
  const engines = byDistance.map((n, i) =>
    `<circle class="engine${i < lit ? ' lit' : ''}" cx="${(CENTER + n.x * scale).toFixed(1)}" cy="${(CENTER + n.z * scale).toFixed(1)}" r="${(n.radius * scale * 0.86).toFixed(1)}"/>`);
  const level = fuel === null
    ? `${dialArc(1)}<text class="unlimited" x="60" y="121">∞</text>`
    : `${dialArc(fuel)}<text class="name" x="60" y="117">${Math.round(fuel * 100)}%</text>`;
  return `<circle class="face" cx="60" cy="60" r="55"/>${engines.join('')}${level}`;
}

/** The direction from which the attitude indicator shows the vehicle: from the south, turned a little to the west, and from above. */
const VIEW_TURN = -0.45;
const VIEW_RISE = 0.27;

/** Projects a vector with the parts east, up and north. `x` and `y` point right and up. `near` points to the viewer. */
export function projectLocal(east: number, up: number, north: number): { x: number; y: number; near: number } {
  const away = north * Math.cos(VIEW_TURN) - east * Math.sin(VIEW_TURN);
  return {
    x: east * Math.cos(VIEW_TURN) + north * Math.sin(VIEW_TURN),
    y: up * Math.cos(VIEW_RISE) + away * Math.sin(VIEW_RISE),
    near: up * Math.sin(VIEW_RISE) - away * Math.cos(VIEW_RISE),
  };
}

/** The outline around points, in order. */
export function outline(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

export interface Attitude {
  /** Rotation from the local axes of the vehicle to the world. */
  orientation: Quaternion;
  /** World directions at the vehicle. */
  up: Vector3;
  north: Vector3;
  /** True when the booster is below the ship. */
  stacked: boolean;
  throttle: number;
}

/** The hull is wider than the real one, so that it is visible at this size. */
const HULL = (VEHICLE_DIAMETER / 2) * 1.35;
/** Height and part of the full radius along the ship. */
const SHIP_RINGS: readonly Point[] = [[0, 1], [36, 1], [42, 0.9], [47, 0.66], [50.5, 0.32], [SHIP_HEIGHT, 0]];
const FLAPS: readonly (readonly Point[])[] = [[[1, 1], [1, 2], [9, 2], [16, 1]], [[38, 0.9], [39, 1.7], [43, 1.6], [47, 0.6]]];

/** The vehicle in three dimensions, in a ball with the horizon and the direction north. */
export function attitudeDial({ orientation, up, north, stacked, throttle }: Attitude): string {
  const east = new Vector3().crossVectors(north, up);
  const v = new Vector3();
  const [bottom, scale] = stacked ? [-BOOSTER_HEIGHT, 0.7] : [0, 1.25];
  const middle = (SHIP_HEIGHT + bottom) / 2;
  const project = (x: number, y: number, z: number) => {
    v.set(x, y, z).applyQuaternion(orientation);
    return projectLocal(v.dot(east), v.dot(up), v.dot(north));
  };
  const point = (x: number, y: number, z: number): Point => {
    const p = project(x, y - middle, z);
    return [CENTER + p.x * scale, CENTER - p.y * scale];
  };
  const shape = (name: string, points: Point[]) => `<path class="${name}" d="M${outline(points).map(at).join('L')}Z"/>`;
  /** The rings of a hull between two angles in units of pi. Angle 0 is local +X, and 0.5 is local +Z. */
  const rings = (list: readonly Point[], from = 0, to = 2) => list.flatMap(([y, part]) =>
    Array.from({ length: 13 }, (_, i) => {
      const a = (from + ((to - from) * i) / 12) * Math.PI;
      return point(Math.cos(a) * HULL * part, y, Math.sin(a) * HULL * part);
    }));

  const tilesNear = project(0, 0, 1).near > 0;
  const flaps = [-1, 1].flatMap((side) => FLAPS.map((flap) => shape('tiles', flap.map(([y, x]) => point(side * x * HULL, y, 0)))));
  const ship = `${flaps.join('')}${shape(tilesNear ? 'steel' : 'tiles', rings(SHIP_RINGS))}${shape(tilesNear ? 'tiles' : 'steel', rings(SHIP_RINGS, tilesNear ? 0 : 1, tilesNear ? 1 : 2))}`;
  const booster = stacked ? shape('booster', rings([[-BOOSTER_HEIGHT, 1], [-1.5, 1]])) : '';
  const flame = throttle > 0.02 ? shape('flame', [...rings([[bottom, 0.75]]), point(0, bottom - (stacked ? 26 : 16) * (0.4 + 0.6 * throttle), 0)]) : '';
  const parts = [flame, booster, ship];
  if (project(0, 1, 0).near < 0) parts.reverse();

  const rim = (e: number, n: number, radius = RADIUS): Point => {
    const p = projectLocal(e * radius, 0, n * radius);
    return [CENTER + p.x, CENTER - p.y];
  };
  const flat = (RADIUS * Math.sin(VIEW_RISE)).toFixed(2);
  const [n, s, e, w] = [rim(0, 1), rim(0, -1), rim(1, 0), rim(-1, 0)];
  const [labelX, labelY] = rim(0, 1, RADIUS * 0.8);
  return `<circle class="face" cx="60" cy="60" r="55"/><circle class="dial" cx="60" cy="60" r="55"/>
    <path class="ground" d="M5 60A55 ${flat} 0 0 1 115 60A55 ${flat} 0 0 1 5 60"/>
    <path class="axis" d="M${at(n)}L${at(s)}M${at(e)}L${at(w)}"/><path class="far" d="M5 60A55 ${flat} 0 0 1 115 60"/>
    ${parts.join('')}<path class="close" d="M5 60A55 ${flat} 0 0 0 115 60"/>
    <text class="name" x="${(labelX - 4).toFixed(1)}" y="${(labelY - 7).toFixed(1)}">N</text>`;
}
