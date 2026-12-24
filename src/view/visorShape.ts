/** The outline of the visor glass: a superellipse around a point near the middle of the picture. */
export const OUTLINE = {
  /** Half of the width, as a part of half the picture width. */
  width: 0.985,
  /** Half of the height, as a part of half the picture height. */
  height: 1.035,
  /** The height of the center above the middle of the picture, as a part of half the picture height. */
  lift: 0.01,
};

/** The exponent of the outline: 2 is an ellipse, and a large value is almost a rectangle. */
export const squarenessFor = (aspect: number) => (aspect < 1 ? 6 : 2.7);

/** A point of a line along the rim. `x` is the distance from the middle of the window, so one line is correct for both sides. */
export interface RimPoint {
  x: number;
  y: number;
  /** The unit direction to the inner side of the glass. */
  inX: number;
  inY: number;
}

/** A line inside the rim at a constant distance `inset`, from the top to the bottom, in CSS pixels. */
export function rimLine(width: number, height: number, inset: number): RimPoint[] {
  const n = squarenessFor(width / height);
  const a = (OUTLINE.width * width) / 2;
  const b = (OUTLINE.height * height) / 2;
  const middle = (height / 2) * (1 - OUTLINE.lift);
  const steps = 240;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = (i / steps) * Math.PI;
    const x = Math.abs(Math.sin(t)) ** (2 / n);
    const y = -Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / n);
    const nx = x ** (n - 1) / a;
    const ny = (Math.sign(y) * Math.abs(y) ** (n - 1)) / b;
    const size = Math.hypot(nx, ny);
    const [inX, inY] = [-nx / size, -ny / size];
    return { x: a * x + inX * inset, y: middle + b * y + inY * inset, inX, inY };
  });
}

/** The point of a rim line at the height `y` of the window. */
export function rimAt(line: readonly RimPoint[], y: number): RimPoint {
  const next = line.findIndex((point) => point.y >= y);
  if (next <= 0) return line[next < 0 ? line.length - 1 : 0]!;
  const [p, q] = [line[next - 1]!, line[next]!];
  const part = (y - p.y) / (q.y - p.y);
  const mix = (from: number, to: number) => from + (to - from) * part;
  return { x: mix(p.x, q.x), y, inX: mix(p.inX, q.inX), inY: mix(p.inY, q.inY) };
}
