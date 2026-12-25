/**
 * The parts that make the ground of a body: craters, lines, blocks, knobs, hills, and color patches.
 * Each part is a function of the position on the map only, so the ground has no end and no repeats.
 */
import { Color } from 'three';
import { hash2, noise } from './terrain-height';

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** One point of the ground. The features change it in their order. */
export interface Surface {
  /** The position on the map of the site in m. */
  x: number;
  z: number;
  /** The distance from the center of the site in m. */
  d: number;
  /** Height in m above the mean radius. A feature adds to it. */
  height: number;
  /** A feature mixes its color into this color. */
  color: Color;
  /** How near the point is to a rim, a cliff, or a ridge, from 0 to 1. */
  rubble: number;
  /** How much a band of grooves covers the point, from 0 to 1. A later band does not go across an earlier one. */
  grooved: number;
}

export type Feature = (at: Surface) => void;

/** The distances in m from the site center at which a feature starts and at which it is complete. */
export type Start = readonly [from: number, to: number];

/** Noise from 0 to 1 with three sizes, each in a different direction. */
export function fbm(x: number, z: number, seed: number): number {
  return noise(x, z, seed) * 0.57 + noise(x * 1.71 - z * 1.11, x * 1.11 + z * 1.71, seed + 1) * 0.29 + noise(x * 3.4 + z * 2.3, z * 3.4 - x * 2.3, seed + 2) * 0.14;
}

export interface CraterSpec {
  /** The mean distance between two craters in m. */
  cell: number;
  /** The range of the radius in m. Most craters are near the smallest radius. */
  radius: readonly [number, number];
  /** The depth relative to the radius, for a crater of medium age. */
  depth: number;
  /** The part of the cells that have a crater. */
  chance: number;
  seed: number;
  start: Start;
  /** The color of a rim. Young craters show more of it. */
  rim?: Color;
  /** The color of a floor. */
  floor?: Color;
}

/** Bowl craters with a raised rim. Each crater has its own age: a young one is deep and sharp, an old one is flat. */
export function craters({ cell, radius: [min, max], depth, chance, seed, start: [from, to], rim, floor }: CraterSpec): Feature {
  const warp = cell * 0.23;
  return (at) => {
    const fade = smooth(from, to, at.d);
    if (fade === 0) return;
    const x = at.x + (noise(at.x / warp, at.z / warp, seed + 7) - 0.5) * cell * 0.09;
    const z = at.z + (noise(at.x / warp, at.z / warp, seed + 8) - 0.5) * cell * 0.09;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        if (hash2(i, j, seed) > chance) continue;
        const r = min + (max - min) * hash2(i, j, seed + 100) ** 2;
        const dx = x - (i + hash2(i, j, seed + 200)) * cell;
        const dz = z - (j + hash2(i, j, seed + 300)) * cell;
        if (dx * dx + dz * dz >= 4.84 * r * r) continue;
        const q = Math.sqrt(dx * dx + dz * dz) / r;
        const age = hash2(i, j, seed + 400);
        const fresh = age * age;
        const deep = r * depth * (0.45 + 1.15 * fresh);
        const lip = deep * (0.2 + 0.2 * fresh);
        if (q < 1) at.height += fade * (lip * q ** 4 - deep * Math.min(1, (1.9 - 0.7 * fresh) * (1 - q * q)));
        else if (q < 1.8) at.height += fade * lip * (1 - (q - 1) / 0.8) ** 2;
        const ring = Math.max(0, 1 - Math.abs(q - 1) / 0.45) * fade;
        at.rubble = Math.max(at.rubble, ring * (0.3 + 0.7 * fresh));
        if (floor && q < 0.8) at.color.lerp(floor, smooth(0.8, 0.45, q) * fade * 0.8);
        if (rim) at.color.lerp(rim, Math.min(1, ring * ring * (0.25 + fresh) + (age > 0.82 ? smooth(2.2, 1, q) * 0.45 * fade : 0)));
      }
    }
  };
}

/**
 * The cross section of a line. `double` has two crests with a trough. `crack` is a sharp trench. `trench` has a flat floor and steep walls.
 * `round` is a soft ridge. `scarp` is a cliff that goes up, and then falls slowly. `grooves` is a band of parallel ridges.
 */
export type Profile = 'double' | 'crack' | 'trench' | 'round' | 'scarp' | 'grooves';

export interface LineSpec {
  profile: Profile;
  /** The direction of the lines in rad from east. */
  angle: number;
  /** The mean distance between two lines in m. */
  spacing: number;
  /** Half of the width in m. */
  width: number;
  /** The height in m of a ridge or of a cliff, or the depth of a trench. */
  height: number;
  seed: number;
  start: Start;
  /** How far in m a line goes to the side of a straight line. */
  wander: number;
  /** The length in m of one bend. */
  bend: number;
  /** The mean length in m of one piece of a line. Without it, a line has no end. */
  length?: number;
  /** The number of ridges in a band of `grooves`. */
  count?: number;
  /** Moves all lines to the side by this part of `spacing`. With 0.5, the site is between two lines. */
  shift?: number;
  /** The color along a line. `reach` is relative to `width`. */
  tint?: { color: Color; reach: number; amount: number };
}

/** The height of a cross section at `t`, which is the distance from the middle of the line relative to half of the width. */
function profile(kind: Profile, t: number, count: number): number {
  const a = Math.abs(t);
  switch (kind) {
    case 'double':
      return Math.exp(-((Math.abs(a - 0.42) / 0.22) ** 1.35)) + (a < 1 ? 0.04 * Math.sin(a * 34) * (1 - a) : 0);
    case 'crack':
      return a < 1 ? -((1 - a) ** 1.3) : 0;
    case 'trench':
      return -smooth(1, 0.62, a);
    case 'round':
      return a < 1 ? (1 - a * a) ** 2 : 0;
    case 'scarp':
      return smooth(-0.1, 0.1, t) * smooth(1, 0.15, t);
    case 'grooves':
      return a < 1 ? (0.5 - 0.5 * Math.cos(t * Math.PI * count + 1.4 * Math.sin(t * 5.3))) * smooth(1, 0.7, a) : 0;
  }
}

/** A family of lines in one direction: ridges, cracks, grooves, valleys, cliffs, or dunes. */
export function lines({ profile: kind, angle, spacing, width, height, seed, start: [from, to], wander, bend, length, count = 4, tint, shift = 0 }: LineSpec): Feature {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (at) => {
    const fade = smooth(from, to, at.d);
    if (fade === 0) return;
    const v = at.z * cos - at.x * sin;
    let u = at.x * cos + at.z * sin - shift * spacing;
    u += (noise(v / bend, 0.5, seed) - 0.5) * 2 * wander + (noise(v / bend * 3.3, 7.5, seed) - 0.5) * wander * 0.4;
    const nearest = Math.round(u / spacing);
    for (let k = nearest - 1; k <= nearest + 1; k++) {
      const wide = width * (0.65 + 0.7 * hash2(k, 1, seed));
      const t = (u - (k + (hash2(k, 0, seed) - 0.5) * 0.7) * spacing) / wide;
      const reach = Math.max(1.2, tint?.reach ?? 0);
      if (t > reach || t < -reach) continue;
      let piece = length ? smooth(0.36, 0.52, noise(v / length, k * 7.31, seed + 3)) : 1;
      if (kind === 'grooves') piece *= 1 - at.grooved;
      if (piece === 0) continue;
      const gain = fade * piece * (0.6 + 0.8 * hash2(k, 2, seed));
      const rise = profile(kind, t, count);
      at.height += rise * height * gain;
      const a = Math.abs(t);
      if (kind !== 'round') at.rubble = Math.max(at.rubble, smooth(1.3, 0.8, a) * piece * fade);
      if (tint) at.color.lerp(tint.color, smooth(tint.reach, tint.reach * 0.35, a) * tint.amount * piece * fade);
      if (kind === 'grooves') {
        const cover = smooth(1.15, 0.85, a) * piece;
        at.color.multiplyScalar(1 + (rise - 0.5) * 0.34 * cover * fade);
        at.grooved = Math.max(at.grooved, cover);
      }
    }
  };
}

/** A high plain with long valleys. One valley goes through the site, so that its walls are on both sides of the site. */
export function valleys({ angle, spacing, width, height, seed, wander, bend, start: [from, to], tint }: Omit<LineSpec, 'profile' | 'length' | 'count'>): Feature {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const bent = (v: number) => (noise(v / bend, 0.5, seed) - 0.5) * 2 * wander;
  const home = bent(0);
  return (at) => {
    const fade = smooth(from, to, at.d);
    if (fade === 0) return;
    const v = at.z * cos - at.x * sin;
    const u = at.x * cos + at.z * sin + bent(v) - home + (noise(at.x / 620, at.z / 620, seed + 1) - 0.5) * width * 0.16;
    const middle = Math.round(u / spacing);
    let t = Infinity;
    for (let k = middle - 1; k <= middle + 1; k++) {
      const off = k === 0 ? 0 : (hash2(k, 0, seed) - 0.5) * 0.4 * spacing;
      t = Math.min(t, Math.abs(u - k * spacing - off) / (width * (k === 0 ? 1 : 0.6 + hash2(k, 1, seed))));
    }
    const wall = smooth(0.7, 1.25, t) * 0.75 + smooth(1.15, 1.55, t) * 0.25;
    at.height += wall * height * fade * (0.85 + 0.3 * noise(at.x / 700, at.z / 700, seed + 2));
    const face = smooth(0.7, 0.95, t) * smooth(1.5, 1.15, t) * fade;
    at.rubble = Math.max(at.rubble, smooth(0.45, 0.8, t) * smooth(1.05, 0.85, t) * fade);
    if (tint) at.color.lerp(tint.color, face * tint.amount * (0.6 + 0.4 * noise(at.x / 260, at.z / 260, seed + 4)));
  };
}

/** The nearest and the second nearest of the points that are in each cell of a square grid. */
const nearest = { first: 0, second: 0, i: 0, j: 0, dx: 0, dz: 0 };

function cellsAt(x: number, z: number, cell: number, seed: number) {
  const px = x / cell;
  const pz = z / cell;
  const cx = Math.floor(px);
  const cz = Math.floor(pz);
  let first = Infinity;
  let second = Infinity;
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      const dx = px - i - 0.15 - 0.7 * hash2(i, j, seed);
      const dz = pz - j - 0.15 - 0.7 * hash2(i, j, seed + 1);
      const d = dx * dx + dz * dz;
      if (d < first) {
        second = first;
        first = d;
        nearest.i = i;
        nearest.j = j;
        nearest.dx = dx * cell;
        nearest.dz = dz * cell;
      } else if (d < second) second = d;
    }
  }
  nearest.first = Math.sqrt(first) * cell;
  nearest.second = Math.sqrt(second) * cell;
  return nearest;
}

export interface CellSpec {
  /** The mean width of a cell in m. */
  cell: number;
  height: number;
  seed: number;
  start: Start;
  /** The color of the lines between the cells. */
  edge?: Color;
  /** The color of the tops of the plates. */
  top?: Color;
  /** The part of the ground that the cells cover, from 0 to 1, in regions of `region` m. The default is all ground. */
  cover?: number;
  region?: number;
}

const covered = (at: Surface, cover: number, region: number, seed: number) => (cover >= 1 ? 1 : smooth(0.48, 0.56, fbm(at.x / region, at.z / region, seed + 9) + cover - 0.5));

/** Broken plates of ice with steep sides. Each plate has its own height and tilt. */
export function plates({ cell, height, seed, start: [from, to], edge, top: cap, cover = 1, region = 900 }: CellSpec): Feature {
  return (at) => {
    const fade = smooth(from, to, at.d) * covered(at, cover, region, seed);
    if (fade === 0) return;
    const x = at.x + (noise(at.x / 37, at.z / 37, seed + 4) - 0.5) * cell * 0.25;
    const z = at.z + (noise(at.x / 37, at.z / 37, seed + 5) - 0.5) * cell * 0.25;
    const c = cellsAt(x, z, cell, seed);
    const gap = c.second - c.first;
    const top = smooth(cell * 0.02, cell * 0.34, gap);
    const lift = 0.35 + 0.65 * hash2(c.i, c.j, seed + 2);
    const tilt = (c.dx * (hash2(c.i, c.j, seed + 3) - 0.5) + c.dz * (hash2(c.i, c.j, seed + 6) - 0.5)) / cell;
    at.height += fade * top * height * Math.max(0.1, lift + tilt);
    at.rubble = Math.max(at.rubble, fade * (1 - top));
    if (cap) at.color.lerp(cap, fade * top * (0.4 + 0.6 * hash2(c.i, c.j, seed + 7)));
    if (edge) at.color.lerp(edge, fade * (1 - top) * 0.85);
  };
}

/** Round shallow pits with a ridge between them, like the skin of a melon. */
export function dimples({ cell, height, seed, start: [from, to], edge, cover = 1, region = 4000 }: CellSpec): Feature {
  return (at) => {
    const fade = smooth(from, to, at.d) * covered(at, cover, region, seed);
    if (fade === 0) return;
    const x = at.x + (noise(at.x / (cell * 0.6), at.z / (cell * 0.6), seed + 4) - 0.5) * cell * 0.45;
    const z = at.z + (noise(at.x / (cell * 0.6), at.z / (cell * 0.6), seed + 5) - 0.5) * cell * 0.45;
    const c = cellsAt(x, z, cell, seed);
    const gap = (c.second - c.first) / cell;
    const ridge = Math.exp(-(((gap - 0.12) / 0.09) ** 2));
    at.height += fade * height * (ridge - 0.7 * smooth(0.2, 0.7, gap));
    at.rubble = Math.max(at.rubble, fade * ridge * 0.6);
    if (edge) at.color.lerp(edge, fade * ridge * 0.7);
  };
}

export interface KnobSpec {
  cell: number;
  radius: readonly [number, number];
  /** The height relative to the radius. */
  rise: number;
  chance: number;
  seed: number;
  start: Start;
  /** The color of the top. */
  color?: Color;
}

/** Steep single hills with a rough top. */
export function knobs({ cell, radius: [min, max], rise, chance, seed, start: [from, to], color }: KnobSpec): Feature {
  return (at) => {
    const fade = smooth(from, to, at.d);
    if (fade === 0) return;
    const rough = noise(at.x / (min * 1.4), at.z / (min * 1.4), seed + 5) - 0.5;
    const cx = Math.floor(at.x / cell);
    const cz = Math.floor(at.z / cell);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        if (hash2(i, j, seed) > chance) continue;
        const r = min + (max - min) * hash2(i, j, seed + 1) ** 2;
        const dx = at.x - (i + hash2(i, j, seed + 2)) * cell;
        const dz = at.z - (j + hash2(i, j, seed + 3)) * cell;
        const q = Math.sqrt(dx * dx + dz * dz) / r + rough * 0.4;
        if (q >= 1.25) continue;
        const up = smooth(1, 0, q);
        at.height += fade * r * rise * up * (1 + rough * 0.6);
        at.rubble = Math.max(at.rubble, fade * smooth(0.5, 0.9, q) * smooth(1.25, 1, q));
        if (color) at.color.lerp(color, fade * smooth(0.35, 0.75, up + rough * 0.9));
      }
    }
  };
}

/** Soft hills. `period` is the size of one hill in m. */
export function hills(period: number, height: number, seed: number, [from, to]: Start): Feature {
  return (at) => {
    const fade = smooth(from, to, at.d);
    if (fade > 0) at.height += fade * fbm(at.x / period, at.z / period, seed) * height;
  };
}

/** One very high cliff that goes from north to south, `west` m west of the site. The ground is high behind it. */
export function cliff(west: number, height: number, seed: number, color: Color): Feature {
  return (at) => {
    const edge = -at.x - west + (fbm(at.z / 2300, 0.5, seed) - 0.5) * 2200 + (noise(at.z / 230, at.x / 610, seed + 3) - 0.5) * 190;
    if (edge <= 0) return;
    const rib = noise(at.z / 170, 0.5, seed + 4) - 0.5;
    const up = smooth(0, height * 1.1, edge + rib * 90);
    at.height += up * height * (0.85 + 0.3 * noise(at.z / 1400, 7.5, seed + 5));
    at.rubble = Math.max(at.rubble, smooth(0, 60, edge) * smooth(height * 0.5, 80, edge));
    at.color.lerp(color, 4 * up * (1 - up) * (0.7 + rib * 0.6));
  };
}

/** One high mountain at a place on the map. `x` and `z` are its position, and `radius` is the radius at its foot. */
export function peak(x: number, z: number, radius: number, height: number, seed: number, color: Color): Feature {
  return (at) => {
    const rough = fbm(at.x / (radius * 0.3), at.z / (radius * 0.3), seed) - 0.5;
    const q = Math.hypot(at.x - x, at.z - z) / radius + rough * 0.5;
    if (q >= 1) return;
    const up = (1 - q) ** 1.6;
    at.height += up * height * (1 + rough * 0.5);
    at.color.lerp(color, smooth(0.15, 0.5, up + rough));
    at.rubble = Math.max(at.rubble, smooth(0.5, 0.9, q) * smooth(1, 0.9, q));
  };
}

/** A color that increases to the north of the site, with an irregular border. */
export function northTint(color: Color, from: number, to: number, seed: number): Feature {
  return (at) => {
    const part = smooth(from, to, -at.z + (fbm(at.x / 900, at.z / 900, seed) - 0.5) * (to - from) * 1.6);
    if (part > 0) at.color.lerp(color, part * 0.85);
  };
}

export interface MountainSpec {
  /** The mean width of one block in m. */
  cell: number;
  /** The range of the height of a block in m. */
  height: readonly [number, number];
  /** The part of the cells that have a block. The others are plain ground. */
  cover: number;
  seed: number;
  /** The distance west of the site in m at which the mountains start. */
  west: number;
  /** The color of the rock of the mountains, and of the snow on the high parts. */
  color: Color;
  snow: Color;
}

/** Wide separate blocks of ice with rough sides, west of the site. Each block has its own height and tilt, and there is flat ground between them. */
export function mountains({ cell, height: [min, max], cover, seed, west, color, snow }: MountainSpec): Feature {
  const wave = (at: Surface, size: number, n: number) => noise(at.x / size, at.z / size, seed + n) - 0.5;
  return (at) => {
    const edge = -at.x - west + (fbm(at.z / 1900, 0.5, seed) - 0.5) * 2600;
    if (edge <= 0) return;
    const c = cellsAt(at.x + wave(at, 2600, 1) * 1500 + wave(at, 700, 2) * 260, at.z + wave(at, 2600, 3) * 1500 + wave(at, 700, 4) * 260, cell, seed);
    if (hash2(c.i, c.j, seed + 5) > cover) return;
    const inside = Math.min(1, Math.max(0, (c.second - c.first) / 2 - cell * 0.02) / (cell * 0.45));
    const up = (1 - (1 - inside) ** 1.2) * smooth(0, 2400, edge);
    if (up <= 0) return;
    const turn = hash2(c.i, c.j, seed + 6) * Math.PI * 2;
    const tilt = 1 + (0.7 * (c.dx * Math.cos(turn) + c.dz * Math.sin(turn))) / cell;
    const rough = wave(at, 1300, 7) * 0.5 + wave(at, 460, 8) * 0.24;
    const top = min + (max - min) * hash2(c.i, c.j, seed + 9);
    at.height *= smooth(0.06, 0, up);
    at.height += up * (top * (tilt + rough) + wave(at, 170, 10) * 90 + wave(at, 60, 11) * 18);
    at.rubble = Math.max(at.rubble, smooth(0, 0.06, up) * smooth(0.5, 0.2, up));
    at.color.lerp(color, smooth(0.01, 0.07, up) * (0.85 + wave(at, 260, 12) * 0.5));
    at.color.lerp(snow, smooth(0.42, 0.6, up + rough * 0.6 + wave(at, 90, 13) * 0.2));
  };
}

export interface PatchSpec {
  color: Color;
  /** The size of one patch in m. */
  period: number;
  /** The part of the ground that the patches cover, from 0 to 1. */
  cover: number;
  seed: number;
  /** The width of the edge, in units of the noise. A small value gives a sharp edge. */
  soft?: number;
  /** The visible part of the color, from 0 to 1. */
  amount?: number;
  /** The patches are this many times longer than wide, in the direction `angle` in rad from east. */
  stretch?: number;
  angle?: number;
  /** A step in m at the edge of a patch: a cliff of layers. */
  step?: number;
  /** The distance from the site at which the step starts. */
  start?: Start;
  /** The part of the ground that the patches cover far to the west of the site. Without it, `cover` applies everywhere. */
  west?: number;
}

/** Irregular regions of a different material. */
export function patches({ color, period, cover, seed, soft = 0.04, amount = 1, stretch = 1, angle = 0, step = 0, start = [90, 260], west }: PatchSpec): Feature {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const limitOf = (part: number) => 0.5 + (0.5 - part) * 0.55;
  return (at) => {
    const limit = limitOf(west === undefined ? cover : cover + (west - cover) * smooth(-1500, 6000, -at.x));
    const u = (at.x * cos + at.z * sin) / (period * stretch);
    const v = (at.z * cos - at.x * sin) / period;
    const warp = (noise(u * 2.7, v * 2.7, seed + 5) - 0.5) * 0.55;
    const value = fbm(u + warp, v - warp, seed) + (noise(u * 11, v * 11, seed + 6) - 0.5) * 0.09;
    const inside = smooth(limit - soft, limit + soft, value);
    if (step) {
      const rise = smooth(limit - 0.035, limit + 0.035, value);
      const fade = smooth(start[0], start[1], at.d);
      at.height += rise * step * fade;
      at.rubble = Math.max(at.rubble, 4 * rise * (1 - rise) * fade);
    }
    if (inside > 0) at.color.lerp(color, inside * amount);
  };
}

/** A small change of the brightness in places of some m, so that no area has one flat color. */
export function mottle(amount: number, seed: number): Feature {
  return (at) => {
    const value = noise(at.x / 34, at.z / 34, seed) * 0.6 + noise(at.x * 0.093 - at.z * 0.065, at.x * 0.065 + at.z * 0.093, seed + 1) * 0.4 + noise(at.x / 230, at.z / 230, seed + 2) - 1;
    at.color.multiplyScalar(1 + value * amount);
  };
}
