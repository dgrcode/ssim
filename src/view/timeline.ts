/** Geometry of the launch interface. */

/** The scale of the timeline is almost linear up to this time in s from the present, and logarithmic after it. */
const LINEAR_TIME = 20;

/**
 * The angle of an event on the arc, in rad. 0 is the top of the arc and means "now".
 * Positive values are in the future, on the right side. The result is from -π/2 to π/2.
 * Near the present, a mark moves with an almost constant speed.
 */
export function eventAngle(eventTime: number, clock: number, span: number): number {
  const ratio = Math.asinh((eventTime - clock) / LINEAR_TIME) / Math.asinh(Math.max(span, 1e-6) / LINEAR_TIME);
  return Math.max(-1, Math.min(1, ratio)) * (Math.PI / 2);
}

/** The longest time between two points of the timeline. */
export function timelineSpan(times: readonly number[]): number {
  if (times.length === 0) return 1;
  return Math.max(1, Math.max(...times) - Math.min(...times, 0));
}

/** The point of an angle from `eventAngle` on an arc. Screen Y points down. */
export function arcPoint(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
  return { x: cx + radius * Math.sin(angle), y: cy - radius * Math.cos(angle) };
}

/**
 * Keeps a minimum angle between the marks, so that they do not cover each other. `angles` are in time order.
 * The marks move away from the present, so that a mark near the present keeps its position.
 * The results stay from `-limit` to `limit`.
 */
export function spreadAngles(angles: readonly number[], gap: number, limit: number): number[] {
  const out = [...angles];
  const now = out.findIndex((angle) => angle >= 0);
  const next = now < 0 ? out.length : now;
  const forward = (from: number) => { for (let i = Math.max(from, 1); i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + gap); };
  const back = (from: number) => { for (let i = Math.min(from, out.length - 2); i >= 0; i--) out[i] = Math.min(out[i]!, out[i + 1]! - gap); };
  forward(next);
  back(next - 1);
  if (out.length && out[out.length - 1]! > limit) { out[out.length - 1] = limit; back(out.length - 2); }
  if (out.length && out[0]! < -limit) { out[0] = -limit; forward(1); }
  return out;
}

/** The sizes in px of the instrument panel at the bottom of the screen. */
export interface PanelLayout {
  /** The diameter of a round instrument. */
  gauge: number;
  /** True when the instruments are in one line below the timeline, and not beside it. */
  stacked: boolean;
  /** The highest point of the arc, and the height from its ends to this point. */
  top: number;
  rise: number;
  /** The largest distance of an event from the middle of the screen. */
  span: number;
  /** The full height. */
  height: number;
}

export function panelLayout(width: number, height: number, timeline: boolean): PanelLayout {
  const low = height < 500;
  const stacked = width < 900 && !low;
  const gauge = stacked ? Math.min(92, (width - 34) / 4) : low ? 64 : Math.min(108, (width - 540) / 4);
  const top = !timeline ? 6 : low ? 24 : 34;
  const rise = low ? 14 : stacked ? 20 : 28;
  const events = stacked && timeline ? 88 : 0;
  return {
    gauge, stacked, top, rise,
    span: stacked ? width / 2 - 26 : Math.min(420, width / 2 - 2 * gauge - 60),
    height: top + rise + events + gauge + (low ? 14 : 20),
  };
}

/** A flat arc: the center and the radius of its circle, and the angle from the top to each end. */
export function flatArc(width: number, rise: number, top: number): { cx: number; cy: number; radius: number; reach: number } {
  const half = width / 2;
  const radius = (half * half + rise * rise) / (2 * rise);
  return { cx: half, cy: top + radius, radius, reach: Math.asin(half / radius) };
}

/**
 * Places a label above or below each mark, so that the labels do not cover each other. `marks` are in time order.
 * A label below a mark stays out of the clock, which has the half width `clock` around `cx`.
 */
export function placeLabels(marks: readonly { x: number; y: number }[], width: number, cx: number, clock: number): { x: number; y: number }[] {
  const placed: { x: number; y: number }[] = [];
  for (const { x, y } of marks) {
    const free = (p: { x: number; y: number }) => placed.every((q) => Math.abs(q.x - p.x) >= width || Math.abs(q.y - p.y) >= 12);
    const options = [y - 12, y - 24, ...(Math.abs(x - cx) > clock ? [y + 19] : []), y - 36].map((height) => ({ x, y: height }));
    placed.push(options.find(free) ?? options[0]!);
  }
  return placed;
}
