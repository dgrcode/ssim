import { Quaternion, Vector3 } from 'three';

export interface Viewport {
  width: number;
  height: number;
  /** Vertical field of view in degrees. */
  fov: number;
}

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** True for an oval between the distances, and not a rectangle. */
  round?: boolean;
}

export interface Projection {
  /** Screen position in CSS pixels. For an off-screen target, the position of the arrow on the edge. */
  x: number;
  y: number;
  onScreen: boolean;
  behind: boolean;
  /** Direction of the edge arrow in rad, with 0 to the right and screen Y down. */
  angle: number;
}

const view = new Vector3();
const inverse = new Quaternion();
const heading = new Vector3();

/** The part of a direction to the back at which an arrow points fully to the bottom. */
const FULLY_BEHIND = 0.3;

/**
 * Projects a position relative to the camera, in world axes, to the screen.
 * The arrow to an object behind the viewer points to the bottom. With `up`, "behind" does not depend on how far the viewer looks up or down.
 */
export function projectMarker(relative: Vector3, camera: Quaternion, vp: Viewport, insets: Insets, up: Vector3 | null = null): Projection {
  view.copy(relative).applyQuaternion(inverse.copy(camera).invert());
  const behind = view.z >= 0;
  const focal = vp.height / 2 / Math.tan((vp.fov * Math.PI) / 360);
  const cx = vp.width / 2;
  const cy = vp.height / 2;
  if (!behind) {
    const x = cx + (view.x / -view.z) * focal;
    const y = cy - (view.y / -view.z) * focal;
    if (x >= 0 && x <= vp.width && y >= 0 && y <= vp.height) return { x, y, onScreen: true, behind, angle: 0 };
  }
  let dx = view.x;
  let dy = -view.y;
  heading.set(0, 0, -1).applyQuaternion(camera);
  if (up) heading.addScaledVector(up, -heading.dot(up));
  const back = -relative.dot(heading.normalize());
  const turn = Math.min(1, Math.max(0, back / (FULLY_BEHIND * relative.length())));
  dy += (Math.hypot(dy, back) - dy) * turn;
  if (Math.hypot(dx, dy) < 1e-9 * Math.abs(view.z) || (dx === 0 && dy === 0)) [dx, dy] = [0, 1];
  const halfW = dx > 0 ? vp.width - insets.right - cx : cx - insets.left;
  const halfH = dy > 0 ? vp.height - insets.bottom - cy : cy - insets.top;
  const scale = insets.round ? 1 / Math.hypot(dx / halfW, dy / halfH) : Math.min(halfW / Math.abs(dx), halfH / Math.abs(dy));
  return { x: cx + dx * scale, y: cy + dy * scale, onScreen: false, behind, angle: Math.atan2(dy, dx) };
}

/**
 * True when a sphere is between the camera and the point.
 * `point` and `center` are relative to the camera.
 */
export function isOccluded(point: Vector3, center: Vector3, radius: number): boolean {
  const distance = point.length();
  if (distance === 0) return false;
  const along = center.dot(point) / distance;
  if (along <= 0) return false;
  const c = center.lengthSq() - radius * radius;
  if (c <= 0) return false;
  const half = along * along - c;
  if (half <= 0) return false;
  return along - Math.sqrt(half) < distance;
}

export interface LabelRequest {
  id: string;
  /** The marker position. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The distance from the marker to the label. */
  gap?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Finds a position for each label so that no two labels overlap. The first request has priority.
 * A label goes to the right, left, top, or bottom of its marker. If those are not free, it moves down or up.
 */
export function layoutLabels(requests: readonly LabelRequest[], vp: { width: number; height: number }, defaultGap = 22, blocked: readonly Rect[] = []): Map<string, Rect> {
  const placed: Rect[] = [...blocked];
  const result = new Map<string, Rect>();
  for (const { id, x, y, width, height, gap = defaultGap } of requests) {
    const clamp = (rx: number, ry: number): Rect => ({
      x: Math.min(Math.max(rx, 4), vp.width - width - 4),
      y: Math.min(Math.max(ry, 4), vp.height - height - 4),
      width,
      height,
    });
    const candidates = [
      clamp(x + gap, y - height / 2),
      clamp(x - gap - width, y - height / 2),
      clamp(x - width / 2, y - gap - height),
      clamp(x - width / 2, y + gap),
    ];
    for (let step = 1; step <= 12; step++) {
      candidates.push(clamp(x + gap, y - height / 2 + step * (height + 4)), clamp(x + gap, y - height / 2 - step * (height + 4)));
      candidates.push(clamp(x - gap - width, y - height / 2 + step * (height + 4)), clamp(x - gap - width, y - height / 2 - step * (height + 4)));
    }
    const rect = candidates.find((c) => !placed.some((p) => overlaps(c, p)));
    if (!rect) continue;
    placed.push(rect);
    result.set(id, rect);
  }
  return result;
}

/**
 * Moves edge arrows along their edge, so that no two arrows are nearer than `gap`. The first point has priority.
 */
export function spreadEdgeMarkers(points: readonly { x: number; y: number }[], vp: { width: number; height: number }, gap = 48): { x: number; y: number }[] {
  const placed: { x: number; y: number }[] = [];
  for (const point of points) {
    const vertical = Math.min(point.x, vp.width - point.x) <= Math.min(point.y, vp.height - point.y);
    const free = (x: number, y: number) =>
      x >= 0 && x <= vp.width && y >= 0 && y <= vp.height && placed.every((p) => Math.hypot(p.x - x, p.y - y) >= gap);
    let next = { ...point };
    for (let step = 0; step <= 2 * points.length; step++) {
      const shift = Math.ceil(step / 2) * gap * (step % 2 ? 1 : -1);
      const candidate = vertical ? { x: point.x, y: point.y + shift } : { x: point.x + shift, y: point.y };
      if (free(candidate.x, candidate.y)) {
        next = candidate;
        break;
      }
    }
    placed.push(next);
  }
  return placed;
}
