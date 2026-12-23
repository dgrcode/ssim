/** Geometry of the semicircular launch timeline. */

/**
 * The angle of an event on the arc, in rad. 0 is the top of the arc and means "now".
 * Positive values are in the future, on the right side. The result is from -π/2 to π/2.
 * The scale is a root function, so that the events near the present have more space.
 */
export function eventAngle(eventTime: number, clock: number, span: number): number {
  const dt = eventTime - clock;
  const ratio = Math.min(1, Math.abs(dt) / Math.max(span, 1e-6));
  return Math.sign(dt) * ratio ** 0.35 * (Math.PI / 2);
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
 * Moves label points up so that two labels on the same side are not on the same line.
 * `sides` is -1 for the left side, 0 for the top, and 1 for the right side. The points are in time order.
 */
export function spreadLabels(points: readonly { x: number; y: number }[], sides: readonly number[], lineHeight = 15, width = 74): { x: number; y: number }[] {
  const placed: { x: number; y: number }[] = [];
  points.forEach((point, i) => {
    const next = { ...point };
    const reach = sides[i] === 0 ? width : width * 1.4;
    while (placed.some((p) => Math.abs(p.x - next.x) < reach && Math.abs(p.y - next.y) < lineHeight)) next.y -= lineHeight;
    placed.push(next);
  });
  return placed;
}

/**
 * Keeps a minimum angle between the marks, so that they do not cover each other. `angles` are in time order.
 * The results stay from `-limit` to `limit`.
 */
export function spreadAngles(angles: readonly number[], gap: number, limit: number): number[] {
  const out: number[] = [];
  for (const angle of angles) out.push(Math.max(-limit, angle, (out[out.length - 1] ?? -Infinity) + gap));
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i]!, i === out.length - 1 ? limit : out[i + 1]! - gap);
  return out;
}

/** The radius in px of the launch timeline for a screen size in px. */
export function timelineRadius(width: number, height: number): number {
  return Math.min(150, width / 2 - 56, Math.max(104, height * 0.19));
}

/** The height in px that the launch interface uses at the bottom of the screen. */
export function launchUiHeight(width: number, height: number): number {
  return timelineRadius(width, height) + 36;
}
