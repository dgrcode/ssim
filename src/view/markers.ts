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
  /** A label that must be farther than this from its marker is absent, in px. */
  leader?: number;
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

/** The offset of each label from its marker in the previous frame. */
export type LabelMemory = Map<string, { dx: number; dy: number }>;

/** The free space in px between a label or an arrow and the edge of the window. */
const MARGIN = 4;
/** A label stays at its offset until a different position is this much nearer to its marker, in px. */
const STAY = 40;
/** The usual `leader` of a label. */
const MAX_LEADER = 260;
/** The box that an edge arrow needs, in px. */
const ARROW = 32;
/** The least distance between two edge arrows, in px. */
export const ARROW_GAP = 48;

const inside = (start: number, size: number, limit: number) => Math.min(Math.max(start, MARGIN), limit - size - MARGIN);

/**
 * The free rectangle with the lowest cost. A free rectangle with the lowest cost touches the start position, the edge of the window,
 * or a side of a taken rectangle, so the search uses only these positions. With `near`, the search ignores positions that are farther
 * than `near.leader` from that point.
 */
function cheapest(width: number, height: number, vp: { width: number; height: number }, taken: readonly Rect[], x: number, y: number, cost: (rect: Rect) => number, near?: { x: number; y: number; leader: number }): Rect | undefined {
  if (near) {
    const reach = { x: near.x - near.leader - width, y: near.y - near.leader - height, width: 2 * (near.leader + width), height: 2 * (near.leader + height) };
    taken = taken.filter((t) => overlaps(t, reach));
  }
  const within = (v: number, center: number, size: number) => !near || (v <= center + near.leader && v >= center - near.leader - size);
  const xs = [x, 0, vp.width, ...taken.flatMap((t) => [t.x - width, t.x + t.width])].map((v) => inside(v, width, vp.width)).filter((v) => within(v, near?.x ?? 0, width));
  const ys = [y, 0, vp.height, ...taken.flatMap((t) => [t.y - height, t.y + t.height])].map((v) => inside(v, height, vp.height)).filter((v) => within(v, near?.y ?? 0, height));
  let best: Rect | undefined;
  let lowest = Infinity;
  for (const left of xs) {
    for (const top of ys) {
      const rect = { x: left, y: top, width, height };
      const value = cost(rect);
      if (value >= lowest || taken.some((t) => overlaps(rect, t))) continue;
      best = rect;
      lowest = value;
    }
  }
  return best;
}

/** The distance from a point to the nearest point of a rectangle. */
function distanceTo(x: number, y: number, rect: Rect): number {
  return Math.hypot(Math.max(rect.x - x, 0, x - rect.x - rect.width), Math.max(rect.y - y, 0, y - rect.y - rect.height));
}

/**
 * Finds a position for each label, so that no label overlaps another label or a blocked area. The first request has priority.
 * A label goes to the right, left, top, or bottom of its marker, or to the nearest free position. A label without such a position is absent.
 * With `memory`, a label keeps its offset from the previous call while that position stays good. A label that cannot stay moves as little as possible.
 */
export function layoutLabels(requests: readonly LabelRequest[], vp: { width: number; height: number }, defaultGap = 22, blocked: readonly Rect[] = [], memory?: LabelMemory): Map<string, Rect> {
  const taken: Rect[] = [...blocked];
  const result = new Map<string, Rect>();
  const free = (rect: Rect) => !taken.some((t) => overlaps(rect, t));
  for (const { id, x, y, width, height, gap = defaultGap, leader = MAX_LEADER } of requests) {
    const at = (left: number, top: number): Rect => ({ x: inside(left, width, vp.width), y: inside(top, height, vp.height), width, height });
    let rect = [at(x + gap, y - height / 2), at(x - gap - width, y - height / 2), at(x - width / 2, y - gap - height), at(x - width / 2, y + gap)].find(free)
      ?? cheapest(width, height, vp, taken, x - width / 2, y - height / 2, (r) => distanceTo(x, y, r) + 0.01 * Math.hypot(r.x + width / 2 - x, r.y + height / 2 - y), { x, y, leader });
    const last = memory?.get(id);
    if (last) {
      const same = at(x + last.dx, y + last.dy);
      if (!free(same)) rect = cheapest(width, height, vp, taken, same.x, same.y, (r) => distanceTo(x, y, r) + Math.hypot(r.x - same.x, r.y - same.y), { x, y, leader }) ?? rect;
      else if (!rect || distanceTo(x, y, same) <= distanceTo(x, y, rect) + STAY) rect = same;
    }
    if (!rect || distanceTo(x, y, rect) > leader) {
      memory?.delete(id);
      continue;
    }
    memory?.set(id, { dx: rect.x - x, dy: rect.y - y });
    taken.push(rect);
    result.set(id, rect);
  }
  return result;
}

/**
 * Moves edge arrows out of the blocked areas and away from each other, with preference for a move along the edge.
 * The first point has priority. A point without a free position does not move.
 */
export function placeArrows(points: readonly { x: number; y: number }[], vp: { width: number; height: number }, blocked: readonly Rect[] = []): { x: number; y: number }[] {
  const taken: Rect[] = [...blocked];
  const half = ARROW / 2;
  const reach = ARROW_GAP - half;
  return points.map((point) => {
    const vertical = Math.min(point.x, vp.width - point.x) <= Math.min(point.y, vp.height - point.y);
    const rect = cheapest(ARROW, ARROW, vp, taken, point.x - half, point.y - half, (r) => {
      const [dx, dy] = [Math.abs(r.x + half - point.x), Math.abs(r.y + half - point.y)];
      return vertical ? 2 * dx + dy : dx + 2 * dy;
    });
    const next = rect ? { x: rect.x + half, y: rect.y + half } : { ...point };
    taken.push({ x: next.x - reach, y: next.y - reach, width: 2 * reach, height: 2 * reach });
    return next;
  });
}
