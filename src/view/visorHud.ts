/** The data that the helmet projects on its glass. */
import type { AlertLevel, BodyData, BodyId, GameState } from '../core/types';
import { flagUrl } from './dom';
import type { Insets, Rect } from './markers';
import { buildReadouts, outsideGases, type Readout, type ReadoutId } from './readouts';
import { textRun, textWidth } from './strokeFont';
import { rimAt, rimLine } from './visorShape';

const BLUE = '#8fd0ff';
const DIM = '#5fa6e0';
const BRIGHT = '#e9f6ff';
const LEVEL: Record<AlertLevel, string> = { normal: BRIGHT, warning: '#ffd23f', critical: '#ff9330', failure: '#ff5247' };

/** Wider lines below each light line: the added width and the opacity. */
const DARK_EDGE = [[14, 0.1], [9, 0.16], [5, 0.24]] as const;
const GLOW = [[7, 0.07], [4.5, 0.11], [2.2, 0.2]] as const;

/** Everything that the projection shows. Equal text means an equal picture. */
export interface VisorData {
  clock: string;
  name: string;
  country: string;
  readouts: Record<ReadoutId, Readout>;
  gases: { name: string; percent: string }[];
  /** In K. */
  temperature: number;
  /** In m/s². */
  gravity: number;
  /** In m/s, or `null` when the captain is on foot. */
  driveSpeed: number | null;
}

/** The elapsed time as `HH:MM:SS`. */
export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

export function visorData(state: GameState, bodies: Record<BodyId, BodyData>, elapsed: number): VisorData {
  const captain = state.crew[0];
  return {
    clock: formatElapsed(elapsed),
    name: captain?.name ?? '',
    country: captain?.country ?? '',
    readouts: buildReadouts(state, bodies),
    gases: outsideGases(state).map(({ name, percent }) => ({ name, percent })),
    temperature: Math.round(state.environment.temperature),
    gravity: Math.round(state.environment.gravity * 100) / 100,
    driveSpeed: state.captain.quad === 'driving' || state.captain.jetpack === 'flying' || state.captain.jetpack === 'landing' ? Math.round(state.environment.speed * 3.6) / 3.6 : null,
  };
}

/** The scale of the projection for a window size. */
export const hudScale = (width: number, height: number) => Math.min(1.5, Math.max(0.6, Math.min(height / 720, width / 1100)));

/** The distances from the rim to the frame line, the scales and the data, for the scale 1. */
const INSET = { frame: 36, scale: 49, data: 64 };

/** The ends of the temperature scale in K. The cold end is below the night on the coldest moons. */
export const TEMPERATURE_SCALE = { cold: 33, hot: 423 };

/** The top of the data at the sides, for the scale 1. */
const TOP = 96;

/** The parts of the window that marks must not cover, in CSS pixels. */
export function visorAreas(width: number, height: number): Rect[] {
  const u = hudScale(width, height);
  const rim = rimLine(width, height, INSET.data * u);
  const rows = [{ top: TOP - 22, bottom: TOP + 56, wide: 135 }, { top: TOP + 56, bottom: TOP + 178, wide: 165 }];
  const sides = rows.flatMap(({ top, bottom, wide }) => {
    const reach = Math.min(width / 2, width / 2 - rimAt(rim, top * u).x + wide * u);
    return [0, width - reach].map((x) => ({ x, y: top * u, width: reach, height: (bottom - top) * u }));
  });
  return [...sides, { x: width / 2 - 150 * u, y: 0, width: 300 * u, height: 88 * u }, { x: 0, y: 0, width, height: 56 * u }];
}

/** The oval on which the arrows to objects out of view are: its distance from the sides of the window. */
export function arrowInsets(width: number, height: number, driving: boolean): Insets {
  const u = hudScale(width, height);
  return { left: width * 0.1, right: width * 0.1, top: 118 * u, bottom: (driving ? 262 : 150) * u, round: true };
}

const flags = new Map<string, HTMLImageElement>();

function flagOf(country: string): HTMLImageElement {
  let flag = flags.get(country);
  if (!flag) {
    flag = new Image();
    flag.src = flagUrl(country);
    flags.set(country, flag);
  }
  return flag;
}

export const flagReady = (country: string) => !country || (flagOf(country).complete && flagOf(country).naturalWidth > 0);

/** Draws the projection for a window of `width` by `height` CSS pixels. */
export function drawVisorHud(g: CanvasRenderingContext2D, width: number, height: number, data: VisorData): void {
  const u = hudScale(width, height);
  const { readouts: r } = data;
  g.save();
  g.clearRect(0, 0, width, height);
  g.lineCap = g.lineJoin = 'round';

  /** Draws lines with a dark edge and a glow. `unit` is the size of one HUD unit in the current scale. */
  const light = (color: string, weight: number, unit: number, draw: () => void) => {
    const pass = (shade: string, alpha: number, wider: number) => {
      g.strokeStyle = shade;
      g.globalAlpha = alpha;
      g.lineWidth = weight + wider * unit;
      draw();
    };
    for (const [wider, alpha] of DARK_EDGE) pass('#000814', alpha, wider);
    for (const [wider, alpha] of GLOW) pass(color === BRIGHT ? '#4aa0ff' : color, alpha, wider);
    pass(color, 1, 0);
  };
  const text = (value: string, x: number, y: number, size: number, color: string, align: 'left' | 'center' | 'right' = 'left', weight = 1.35) => {
    const s = size * u;
    const run = textRun(value);
    const path = new Path2D(run.path);
    g.save();
    g.translate(x - (align === 'left' ? 0 : textWidth(value, s) * (align === 'right' ? 1 : 0.5)), y);
    g.scale(s / 6, s / 6);
    light(color, (weight * u * 6) / s, (u * 6) / s, () => g.stroke(path));
    g.fillStyle = color;
    g.font = '500 8px system-ui, sans-serif';
    for (const { char, x: at } of run.missing) g.fillText(char, at, 6);
    g.restore();
  };
  const line = (color: string, weight: number, ...points: (readonly [number, number])[]) =>
    light(color, weight * u, u, () => {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    });
  const reading = (item: Readout, x: number, y: number, size: number, align: 'left' | 'right') => {
    const color = LEVEL[item.level];
    const value = align === 'left' ? item.value : item.unit;
    const unitSize = size * 0.55;
    const room = textWidth(align === 'left' ? item.value : item.unit, (align === 'left' ? size : unitSize) * u) + 7 * u;
    if (align === 'left') {
      text(value, x, y, size, color, 'left', size > 20 ? 2 : 1.6);
      text(item.unit, x + room, y + (size - unitSize) * u, unitSize, BLUE);
    } else {
      text(item.unit, x, y + (size - unitSize) * u, unitSize, BLUE, 'right');
      text(item.value, x - (item.unit ? room : 0), y, size, color, 'right', size > 20 ? 2 : 1.6);
    }
  };
  const middle = width / 2;
  type Side = -1 | 1;
  const dataRim = rimLine(width, height, INSET.data * u);
  /** Draws a row that starts at the rim. The row leans as the rim does, but less, so that it stays easy to read. */
  const row = (side: Side, y: number, draw: (align: 'left' | 'right') => void) => {
    g.save();
    g.translate(middle + side * rimAt(dataRim, y * u).x, y * u);
    g.rotate(side * 0.17 * Math.max(0, 1 - (2 * y * u) / height));
    draw(side < 0 ? 'left' : 'right');
    g.restore();
  };
  const scaleRim = rimLine(width, height, INSET.scale * u);
  /** A scale along the rim with a pointer. `part` is from 0 at the bottom to 1 at the top. */
  const scale = (side: Side, part: number, marks: readonly number[], color: string) => {
    const [low, high] = [(TOP + 172) * u, (TOP - 14) * u];
    const at = low + (high - low) * Math.min(1, Math.max(0, part));
    const along = (from: number) => [rimAt(scaleRim, from), ...scaleRim.filter((p) => p.y > from && p.y < low), rimAt(scaleRim, low)].map((p) => [middle + side * p.x, p.y] as const);
    const across = (y: number, reach: number, weight: number, shade: string) => {
      const p = rimAt(scaleRim, y);
      line(shade, weight, [middle + side * (p.x - p.inX * reach * u), p.y - p.inY * reach * u], [middle + side * (p.x + p.inX * reach * u), p.y + p.inY * reach * u]);
    };
    line(DIM, 1, ...along(high));
    for (const mark of marks) across(low + (high - low) * mark, 3, 1, DIM);
    line(color, 3, ...along(at));
    across(at, 7, 1.4, color);
  };

  text(data.clock, middle, 20 * u, 25, BRIGHT, 'center', 2.4);
  text('EVA TIME', middle, 58 * u, 9, BLUE, 'center');
  const frame = rimLine(width, height, INSET.frame * u);
  const second = rimLine(width, height, (INSET.frame + 7) * u);
  for (const s of [-1, 1] as const) {
    const part = (points: typeof frame, from: number, to: (p: (typeof frame)[number]) => boolean) => points.filter((p) => p.y < height / 2 && p.x > from * u && to(p)).map((p) => [middle + s * p.x, p.y] as const);
    line(BLUE, 1.6, [middle + s * 58 * u, 63 * u], [middle + s * 104 * u, 63 * u], ...part(frame, 142, (p) => p.y < (TOP + 172) * u));
    line(DIM, 1, ...part(second, 154, (p) => p.x < 250 * u));
    const ticks = 32;
    for (let i = 0; i <= ticks; i++) {
      const p = rimAt(frame, (TOP + 190) * u + (height * 0.86 - (TOP + 190) * u) * (i / ticks));
      const reach = (i % 8 === 0 ? 12 : 5) * u;
      line(DIM, 1, [middle + s * p.x, p.y], [middle + s * (p.x + p.inX * reach), p.y + p.inY * reach]);
    }
  }

  const [cold, hot] = [TEMPERATURE_SCALE.cold, TEMPERATURE_SCALE.hot];
  scale(-1, (data.temperature - cold) / (hot - cold), [0, (273 - cold) / (hot - cold), 1], LEVEL[r.temperature.level]);
  scale(1, data.gravity / (2 * 9.80665), [0, 0.5, 1], LEVEL.normal);

  const label = (side: Side, y: number, value: string, size = 9, color = BLUE) => row(side, y, (align) => text(value, 0, 0, size, color, align));
  const value = (side: Side, y: number, item: Readout, size: number) => row(side, y, (align) => reading(item, 0, 0, size, align));
  label(-1, TOP, 'EXT TEMP');
  value(-1, TOP + 18, r.temperature, 29);
  label(-1, TOP + 68, 'PRESSURE');
  value(-1, TOP + 83, r.pressure, 15);
  label(-1, TOP + 117, 'ATMOSPHERE');
  value(-1, TOP + 132, r.air, 12);
  label(-1, TOP + 156, data.gases.map((gas) => `${gas.name} ${gas.percent}`).join('  '), 8.5);

  const name = data.name.toUpperCase();
  row(1, TOP, () => {
    text(name, 0, 0, 11, BRIGHT, 'right', 1.5);
    if (!data.country || !flagReady(data.country)) return;
    g.globalAlpha = 0.85;
    g.drawImage(flagOf(data.country), -textWidth(name, 11 * u) - 26 * u, -1 * u, 18 * u, 13 * u);
    g.globalAlpha = 1;
  });
  label(1, TOP + 34, 'GRAVITY');
  value(1, TOP + 50, r.gravity, 24);
  label(1, TOP + 100, 'SIGNAL DELAY EARTH');
  value(1, TOP + 115, r.radio, 15);

  if (data.driveSpeed !== null) {
    const y = height - 190 * u;
    const part = Math.min(1, Math.abs(data.driveSpeed) / 11.2);
    text(r.speed.value, middle, y, 30, LEVEL[r.speed.level], 'center', 2.4);
    text(r.speed.unit, middle, y + 40 * u, 10, BLUE, 'center');
    const arc = (to: number, color: string, weight: number) => light(color, weight * u, u, () => {
      g.beginPath();
      g.arc(middle, y + 24 * u, 66 * u, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * to));
      g.stroke();
    });
    arc(1, DIM, 1);
    if (part > 0.005) arc(part, BRIGHT, 3);
  }
  g.restore();
}
