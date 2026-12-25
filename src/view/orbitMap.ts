import { Vector3 } from 'three';
import type { GameContext } from '../core/types';
import { el, setHtml } from './dom';
import { formatDistance, formatDuration } from './format';
import { orbitPath, orbitPeriod, shipOrbit, sinkTitle, timeToReach, type OrbitStatus } from './orbit';

/** The radius of the map in its own units. */
const SIZE = 100;
/** The color of each body, on the map and in the target list. */
export const COLORS: Partial<Record<string, string>> = { sun: '#ffcf6b', earth: '#4a86cf', moon: '#a8a6a1', mars: '#c1693f', mercury: '#9d8f80', venus: '#e8c787', jupiter: '#c39a74', saturn: '#d9c08a', uranus: '#9fd3da', neptune: '#5d86c9',
  phobos: '#8a7a6c', deimos: '#b0a08c', io: '#e6cf55', europa: '#d9cbb0', ganymede: '#a2968a', callisto: '#857867', mimas: '#c4c4c4', enceladus: '#eef6fa', tethys: '#d6d8d6', dione: '#bdbcb8', rhea: '#a9a7a2', titan: '#d69a3c', iapetus: '#a08a6e', miranda: '#a7adb3', ariel: '#c3c6c9', umbriel: '#80838a', titania: '#b3a49a', oberon: '#a3877d', triton: '#d8b9b4', pluto: '#d9b38c', charon: '#9a938e',
};
/** The least radius of the body on the map, so that a very small moon stays visible. */
const LEAST_BODY = 4;
const TITLES: Record<OrbitStatus, string> = { stable: 'Stable orbit', impact: 'Impact', air: 'Enters atmosphere', leaving: 'Leaving', guided: 'Autopilot' };

/** A round map of the nearest body and of the orbit of the ship. The view is perpendicular to the orbit. */
export class OrbitMap {
  readonly root: HTMLElement;
  private art: SVGSVGElement;
  private text: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'orbit-map', parent);
    this.art = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.art.setAttribute('viewBox', `${-SIZE - 2} ${-SIZE - 2} ${2 * SIZE + 4} ${2 * SIZE + 4}`);
    this.root.append(this.art);
    this.text = el('div', 'orbit-text', this.root);
    this.root.hidden = true;
  }

  update(ctx: GameContext): void {
    const { phase, ship, time } = ctx.state;
    const near = (phase === 'space' || phase === 'landing') && ship.fastTravel === 0 ? shipOrbit(ctx) : null;
    this.root.hidden = !near;
    if (!near) return;
    const { body, center, position, velocity, orbit, held, air, status } = near;
    this.root.dataset.status = status;

    const far = Math.max(orbit.distance, Math.min(orbit.highest, Math.max(4 * body.radius, 2 * orbit.distance)), 1.1 * body.radius);
    const scale = (SIZE * 0.88) / far;
    const normal = new Vector3().crossVectors(orbit.toLowest, orbit.ahead);
    const right = new Vector3(1, 0, 0).projectOnPlane(normal);
    if (right.lengthSq() < 0.01) right.set(0, 0, 1).projectOnPlane(normal);
    right.normalize();
    const above = new Vector3().crossVectors(normal, right);
    const onMap = (v: Vector3) => ({ x: v.dot(right) * scale, y: -v.dot(above) * scale });
    const inPlane = (x: number, y: number) => onMap(orbit.toLowest.clone().multiplyScalar(x).addScaledVector(orbit.ahead, y));
    const f = (n: number) => n.toFixed(1);

    const path = orbitPath(orbit, body.radius, (SIZE * 1.6) / scale).map(({ x, y }) => inPlane(x, y));
    const line = path.map(({ x, y }, i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
    const here = onMap(position);
    const ahead = onMap(velocity);
    const heading = (Math.atan2(ahead.y, ahead.x) * 180) / Math.PI;
    const size = Math.max(body.radius * scale, LEAST_BODY);
    const sun = body.id === 'sun' ? null : onMap(ctx.ephemeris.position('sun', time, new Vector3()).sub(center));
    const night = sun && `<path class="night" transform="rotate(${f((Math.atan2(sun.y, sun.x) * 180) / Math.PI)})" d="M0 ${f(-size)}A${f(size)} ${f(size)} 0 0 0 0 ${f(size)}Z"/>`;
    const end = status === 'impact' ? path[path.length - 1] : null;
    setHtml(this.art, `<defs><clipPath id="orbit-clip"><circle r="${SIZE}"/></clipPath></defs><circle class="face" r="${SIZE}"/>
      <g clip-path="url(#orbit-clip)">${body.atmosphere ? `<circle class="air" r="${f(air * scale)}"/>` : ''}
      <circle r="${f(size)}" fill="${COLORS[body.id] ?? '#8a93a0'}"/>${night ?? ''}<path class="path" d="${line}"/>
      ${end ? `<path class="end" d="M${f(end.x - 5)} ${f(end.y - 5)}l10 10m0-10l-10 10"/>` : ''}
      <path class="ship" transform="translate(${f(here.x)} ${f(here.y)}) rotate(${f(heading)})" d="M8 0L-5 5L-2 0L-5-5Z"/></g>`);

    const height = (distance: number) => {
      const { value, unit } = formatDistance(distance - body.radius);
      return `${value} ${unit}`;
    };
    const impact = status === 'impact' ? timeToReach(orbit, body.radius) : null;
    const sink = sinkTitle(body, orbit, status);
    const title = impact !== null ? `Impact in ${formatDuration(impact)}` : status === 'leaving' ? `Leaving · ${body.name}` : sink ?? TITLES[status];
    const lowest = status === 'impact' || sink || status === 'guided' || (status === 'leaving' && orbit.angle > 0) ? '' : `<span>Lowest ${height(orbit.lowest)}</span>`;
    const highest = status === 'leaving' || status === 'guided' || !Number.isFinite(orbit.highest) ? '' : `<span>Highest ${height(orbit.highest)}</span>`;
    const turn = status === 'stable' ? orbitPeriod(orbit) : held;
    const period = turn === null ? '' : `<span>One orbit ${formatDuration(turn)}</span>`;
    setHtml(this.text, `<b>${title}</b>${highest}${lowest}${period}`);
  }
}
