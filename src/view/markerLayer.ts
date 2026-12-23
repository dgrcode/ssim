import { Vector3 } from 'three';
import type { BodyId, GameContext } from '../core/types';
import { el, setHtml } from './dom';
import { formatFarDistance } from './format';
import { isOccluded, layoutLabels, projectMarker, spreadEdgeMarkers, type Rect } from './markers';

interface Mark {
  ring: HTMLElement;
  label: HTMLElement;
  line: SVGLineElement;
}

/** Augmented-reality marks on the screen positions of the bodies. */
export class MarkerLayer {
  private root: HTMLElement;
  private lines: SVGSVGElement;
  private marks = new Map<BodyId, Mark>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'markers', parent);
    this.lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.root.append(this.lines);
  }

  private mark(id: BodyId): Mark {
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

  /**
   * `blocked` are the areas of panels that labels must not cover.
   * `covered` is true for a screen point behind a part of the cockpit.
   */
  update(ctx: GameContext, visible: boolean, blocked: readonly Rect[], covered: (x: number, y: number) => boolean): void {
    this.root.hidden = !visible;
    if (!visible) return;
    const { state, camera, cameraPosition, ephemeris, bodies } = ctx;
    const vp = { width: innerWidth, height: innerHeight, fov: camera.fov };
    const small = innerWidth < 720;
    const insets = { left: 28, right: 28, top: small ? 150 : 90, bottom: small ? 230 : 130 };
    const all = Object.values(bodies).map((body) => ({ body, relative: ephemeris.position(body.id, state.time, new Vector3()).sub(cameraPosition) }));
    all.sort((a, b) => Number(b.body.id === state.target) - Number(a.body.id === state.target) || a.relative.length() - b.relative.length());

    const projected = all.map(({ relative }) => projectMarker(relative, camera.quaternion, vp, insets));
    const edge = projected.filter((p, i) => !p.onScreen && all[i]!.relative.length() - all[i]!.body.radius >= all[i]!.body.radius * 0.6);
    for (const p of edge) {
      const panel = blocked.find((r) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height);
      if (panel) p.x = p.x > vp.width / 2 ? panel.x - 20 : panel.x + panel.width + 20;
    }
    spreadEdgeMarkers(edge, vp).forEach((position, i) => Object.assign(edge[i]!, position));

    const shown: { id: BodyId; x: number; y: number }[] = [];
    const requests = [];
    for (const [index, { body, relative }] of all.entries()) {
      const mark = this.mark(body.id);
      const distance = relative.length() - body.radius;
      if (distance < body.radius * 0.6) {
        this.show(mark, false);
        continue;
      }
      const p = projected[index]!;
      const hider = all.find((o) => o.body !== body && isOccluded(relative, o.relative, o.body.radius));
      const isTarget = state.target === body.id;
      const dim = !!hider || (p.onScreen && covered(p.x, p.y));
      this.show(mark, true);
      const angular = Math.asin(Math.min(1, body.radius / relative.length()));
      const apparent = (Math.tan(angular) * vp.height) / Math.tan((vp.fov * Math.PI) / 360);
      const size = p.onScreen ? Math.max(isTarget ? 34 : 22, Math.min(apparent + 12, vp.height * 0.6)) : 26;
      mark.ring.className = `mark-ring${p.onScreen ? '' : ' edge'}${isTarget ? ' target' : ''}${dim ? ' dim' : ''}`;
      mark.ring.style.cssText = `width:${size}px;height:${size}px;transform:translate(${p.x - size / 2}px,${p.y - size / 2}px)${p.onScreen ? '' : ` rotate(${p.angle}rad)`}`;
      mark.label.className = `mark-label${isTarget ? ' target' : ''}${dim ? ' dim' : ''}`;
      setHtml(mark.label, `<b>${body.name}</b><span>${formatFarDistance(distance)}</span>${hider ? `<em>OCCULTED · ${hider.body.name}</em>` : ''}`);
      const gap = (p.onScreen ? Math.min(size / 2, 60) : 14) + 8;
      shown.push({ id: body.id, x: p.x, y: p.y });
      requests.push({ id: body.id as string, x: p.x, y: p.y, width: mark.label.offsetWidth, height: mark.label.offsetHeight, gap });
    }

    const rings = requests.map((r) => ({ x: r.x - 14, y: r.y - 14, width: 28, height: 28 }));
    const rects = layoutLabels(requests, vp, 22, [...blocked, ...rings]);
    for (const { id, x, y } of shown) {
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
      const far = Math.hypot(toX - x, toY - y) > 40;
      mark.line.style.display = far ? '' : 'none';
      if (far) for (const [k, v] of Object.entries({ x1: x, y1: y, x2: toX, y2: toY })) mark.line.setAttribute(k, String(v));
    }
  }
}
