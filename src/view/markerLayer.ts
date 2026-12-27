import { Vector3 } from 'three';
import { BOOSTER_HEIGHT, SHIP_HEIGHT } from '../core/sites';
import type { GameContext } from '../core/types';
import { el, setHtml } from './dom';
import { formatFarDistance, formatSpeed } from './format';
import { canHaveMark, chooseMarks, importantMarks } from './markRank';
import { isOccluded, layoutLabels, placeArrows, projectMarker, type Insets, type LabelMemory, type Rect } from './markers';
import { textSvg } from './strokeFont';

interface Mark {
  ring: HTMLElement;
  label: HTMLElement;
  line: SVGLineElement;
}

/** An object that gets a mark. Positions are relative to the camera. */
interface Item {
  id: string;
  name: string;
  /** The radius in m, or 0 for an object that is not a body. */
  radius: number;
  relative: Vector3;
  /** The distance in m that the label shows. The default is the distance from the camera. */
  distance?: number;
  /** The second line of the label. The default is the distance. */
  note?: string;
  /** A green crosshair, for a direction and not an object. */
  crosshair?: boolean;
}

/** The distance in m from which the ship gets a mark on foot. */
const SHIP_MARK_FROM = 60;
/** The gap in m between the two stages from which the booster gets a mark. */
const BOOSTER_MARK_FROM = 50;

/** The longest line in px from a minor mark to its label, in addition to the gap. A label that shows stays up to the higher value. */
const MINOR_LEADER_NEW = 30;
const MINOR_LEADER_KEEP = 70;

/** Augmented-reality marks on the screen positions of the bodies. */
export class MarkerLayer {
  readonly root: HTMLElement;
  private lines: SVGSVGElement;
  private marks = new Map<string, Mark>();
  private memory: LabelMemory = new Map();
  /** Selects the marks for a photo. `null` means that the game selects them. */
  photo: { shows(id: string): boolean } | null = null;
  /** The objects in the picture that can have a mark, also without one. Only the photo mode sets them. */
  available: { id: string; name: string }[] = [];
  /** The ids of the marks in the last picture. */
  private last = new Set<string>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'markers', parent);
    this.lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.root.append(this.lines);
  }

  private mark(id: string): Mark {
    let mark = this.marks.get(id);
    if (!mark) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      this.lines.append(line);
      mark = { ring: el('div', 'mark-ring', this.root), label: el('div', 'mark-label', this.root), line };
      this.marks.set(id, mark);
    }
    return mark;
  }

  private show(mark: Mark, visible: boolean): void {
    mark.ring.hidden = !visible;
    mark.label.hidden = !visible;
    mark.line.style.display = visible ? '' : 'none';
  }

  /** The direction of the motion around the reference body, when the player controls the ship. */
  private flightDirection(ctx: GameContext): Item | null {
    const { phase, ship, time } = ctx.state;
    if (phase !== 'space' || (ship.autopilot !== 'manual' && ship.autopilot !== 'coast')) return null;
    const relative = ship.velocity.clone().sub(ctx.ephemeris.velocity(ship.referenceBody, time, new Vector3()));
    const { value, unit } = formatSpeed(relative.length());
    if (relative.lengthSq() < 1) return null;
    return { id: 'direction', name: 'Flight direction', radius: 0, relative: relative.setLength(1000), note: `${value} ${unit}`, crosshair: true };
  }

  /** The booster between the separation and its landing. */
  private flyingBooster(ctx: GameContext): Item | null {
    const { booster, ship, launch } = ctx.state;
    if (booster.attached || booster.landed || !launch.events.some((e) => e.id === 'separation' && e.done)) return null;
    const axis = new Vector3(0, BOOSTER_HEIGHT, 0).applyQuaternion(booster.orientation);
    const distance = booster.position.clone().add(axis).distanceTo(ship.position);
    if (distance < BOOSTER_MARK_FROM) return null;
    return { id: 'booster', name: 'Booster', radius: 0, relative: axis.multiplyScalar(0.5).add(booster.position).sub(ctx.cameraPosition), distance };
  }

  /**
   * A body that is in view has a mark, when `markRank.ts` permits it. Out of view, only an important object has one.
   * `blocked` are the areas of the interface that labels and edge arrows must not cover.
   * `covered` is true for a screen point behind a part of the cockpit.
   * `projected` draws the marks as light on a glass. `edges` is the space between the edge arrows and the window.
   */
  update(ctx: GameContext, visible: boolean, blocked: readonly Rect[], covered: (x: number, y: number) => boolean, projected = false, edges: Insets | null = null, band = 0): void {
    this.root.hidden = !visible;
    this.root.classList.toggle('projected', projected);
    if (!visible) return;
    const { state, camera, cameraPosition, ephemeris, bodies } = ctx;
    const vp = { width: innerWidth, height: innerHeight, fov: camera.fov };
    const small = innerWidth < 720;
    const insets = edges ?? { left: 28, right: 28, top: small ? 150 : 90, bottom: Math.max(small ? 230 : 130, band + (small ? 100 : 24)) };
    const home = state.ship.referenceBody;
    const all: Item[] = Object.values(bodies)
      .filter(({ id }) => canHaveMark(id, bodies, state.target, home))
      .map(({ id, name, radius }) => ({ id, name, radius, relative: ephemeris.position(id, state.time, new Vector3()).sub(cameraPosition) }));
    if (state.phase === 'surface') {
      const middle = new Vector3(0, SHIP_HEIGHT / 2, 0).applyQuaternion(state.ship.orientation).add(state.ship.position);
      if (middle.distanceTo(state.captain.position) > SHIP_MARK_FROM) all.push({ id: 'ship', name: 'Ship', radius: 0, relative: middle.sub(cameraPosition) });
    }
    const booster = this.flyingBooster(ctx);
    if (booster) all.push(booster);
    const direction = this.flightDirection(ctx);
    if (direction) all.push(direction);

    const up = state.phase === 'surface' ? ephemeris.position(state.ship.referenceBody, state.time, new Vector3()).sub(state.captain.position).normalize().negate() : null;
    const important = importantMarks(bodies, state.target, home);
    const inSight = all.flatMap((body) => {
      const { relative, radius } = body;
      const p = projectMarker(relative, camera.quaternion, vp, insets, up);
      const distance = body.distance ?? relative.length() - radius;
      const hider = all.find((o) => o !== body && o.radius > 0 && isOccluded(relative, o.relative, o.radius));
      const inView = p.onScreen && !hider && !covered(p.x, p.y);
      if (distance < radius * 0.6 || (radius > 0 && !inView && !important.includes(body.id))) return [];
      const apparent = Math.asin(Math.min(1, radius / relative.length()));
      return [{ id: body.id, x: p.x, y: p.y, onScreen: p.onScreen, apparent, body, p, distance, hider, dim: !!hider || (p.onScreen && !inView) }];
    });
    const { photo } = this;
    const inPhoto = photo ? inSight.filter((mark) => mark.onScreen) : inSight;
    this.available = photo ? inPhoto.map(({ body: { id, name } }) => ({ id, name })) : [];
    const marked = chooseMarks(photo ? inPhoto.filter(({ id }) => photo.shows(id)) : inSight, important, this.last);
    this.last = new Set(marked.map((m) => m.id));
    for (const [id, mark] of this.marks) {
      if (this.last.has(id)) continue;
      this.show(mark, false);
      this.memory.delete(id);
    }
    const edge = marked.filter(({ p }) => !p.onScreen).map(({ p }) => p);
    placeArrows(edge, vp, blocked).forEach((position, i) => Object.assign(edge[i]!, position));

    const shown: { id: string; x: number; y: number; reach: number }[] = [];
    const pending = [];
    for (const { body, p, apparent: angle, distance, hider, dim } of marked) {
      const mark = this.mark(body.id);
      const note = body.note ?? formatFarDistance(distance);
      const isTarget = state.target === body.id;
      this.show(mark, true);
      const apparent = (Math.tan(angle) * vp.height) / Math.tan((vp.fov * Math.PI) / 360);
      const kind = body.crosshair ? ' crosshair' : '';
      const size = p.onScreen && body.crosshair ? 38 : p.onScreen ? Math.max(isTarget ? 34 : 22, Math.min(apparent + 12, vp.height * 0.6)) : 26;
      mark.ring.className = `mark-ring${kind}${p.onScreen ? '' : ' edge'}${isTarget ? ' target' : ''}${dim ? ' dim' : ''}`;
      mark.ring.style.cssText = `width:${size}px;height:${size}px;transform:translate(${p.x - size / 2}px,${p.y - size / 2}px)${p.onScreen ? '' : ` rotate(${p.angle}rad)`}`;
      mark.label.className = `mark-label${kind}${isTarget ? ' target' : ''}${dim ? ' dim' : ''}`;
      setHtml(mark.label, projected
        ? `${textSvg(body.name.toUpperCase(), 11, 1.5)}${textSvg(note, 9, 1.1)}${hider ? textSvg(`BEHIND ${hider.name.toUpperCase()}`, 7, 1) : ''}`
        : `<b>${body.name}</b><span>${note}</span>${hider ? `<em>OCCULTED · ${hider.name}</em>` : ''}`);
      const reach = p.onScreen ? size / 2 : 14;
      const gap = Math.min(reach, 60) + (projected ? 20 : 8);
      shown.push({ id: body.id, x: p.x, y: p.y, reach });
      const leader = important.includes(body.id) ? undefined : gap + (this.memory.has(body.id) ? MINOR_LEADER_KEEP : MINOR_LEADER_NEW);
      pending.push({ id: body.id, label: mark.label, x: p.x, y: p.y, gap, leader });
    }
    // A read of a size after a change makes the browser calculate the layout again, so all reads come after all changes.
    const requests = pending.map(({ label, ...request }) => ({ ...request, width: label.offsetWidth, height: label.offsetHeight }));

    const rings = requests.map((r) => ({ x: r.x - 14, y: r.y - 14, width: 28, height: 28 }));
    const rects = layoutLabels(requests, vp, 22, [...blocked, ...rings], this.memory);
    for (const { id, x, y, reach } of shown) {
      const mark = this.mark(id);
      const rect = rects.get(id);
      if (!rect) {
        mark.label.hidden = true;
        mark.line.style.display = 'none';
        continue;
      }
      mark.label.style.transform = `translate(${rect.x}px,${rect.y}px)`;
      const toX = Math.max(rect.x, Math.min(x, rect.x + rect.width));
      const toY = Math.max(rect.y, Math.min(y, rect.y + rect.height));
      const length = Math.hypot(toX - x, toY - y);
      const far = projected ? length > reach + 4 : length > 40;
      const from = projected && length > 0 ? Math.min(1, (reach + 2) / length) : 0;
      mark.line.style.display = far ? '' : 'none';
      if (far) for (const [k, v] of Object.entries({ x1: x + (toX - x) * from, y1: y + (toY - y) * from, x2: toX, y2: toY })) mark.line.setAttribute(k, String(v));
    }
  }
}
