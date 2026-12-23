import type { GameContext, LaunchEventId } from '../core/types';
import { el, setHtml } from './dom';
import { formatClock } from './format';
import { icon, type IconName } from './icons';
import { arcPoint, eventAngle, spreadAngles, spreadLabels, timelineRadius, timelineSpan } from './timeline';

const EVENTS: Record<LaunchEventId, { icon: IconName; label: string; button: string }> = {
  countdown: { icon: 'countdown', label: 'COUNTDOWN', button: 'Start countdown' },
  ignition: { icon: 'ignition', label: 'IGNITION', button: 'Ignition' },
  separation: { icon: 'separation', label: 'STAGE SEP', button: 'Stage separation' },
  'booster-landing': { icon: 'booster', label: 'BOOSTER LDG', button: 'Booster landing' },
  orbit: { icon: 'orbit', label: 'ORBIT', button: 'Orbit' },
};

/** The labels for a narrow screen. */
const SHORT_LABELS: Record<LaunchEventId, string> = { countdown: 'COUNT', ignition: 'IGN', separation: 'SEP', 'booster-landing': 'LDG', orbit: 'ORBIT' };

const LINGER_MS = 8000;

/** The semicircular launch timeline, the launch button, and the large countdown number. */
export class TimelineView {
  private root: HTMLElement;
  private art: SVGSVGElement;
  private button: HTMLButtonElement;
  private count: HTMLElement;
  /** The time in ms until which the timeline stays after the launch. */
  private until = 0;

  constructor(parent: HTMLElement, onPress: () => void) {
    this.root = el('div', 'timeline', parent);
    this.art = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.root.append(this.art);
    this.button = el('button', 'launch-btn nav', this.root);
    this.button.dataset.key = 'launch';
    this.button.dataset.primary = '';
    this.button.addEventListener('click', onPress);
    this.count = el('div', 'countdown', parent);
  }

  /** Returns true while the timeline is on the screen. It stays for some seconds after the ship is in orbit. */
  update(ctx: GameContext): boolean {
    const { launch, phase } = ctx.state;
    const launching = phase === 'launchpad' || phase === 'ascent';
    if (launching && !launch.events.some((e) => e.id === 'orbit' && e.done)) this.until = performance.now() + LINGER_MS;
    const visible = launch.events.length > 0 && (launching || phase === 'space') && performance.now() < this.until;
    this.root.hidden = !visible;
    this.count.hidden = !(visible && phase === 'launchpad' && launch.waitingFor === null && launch.clock < 0);
    if (!visible) return false;
    if (!this.count.hidden) setHtml(this.count, `<b>${Math.ceil(-launch.clock)}</b>`);

    const narrow = innerWidth < 600 || innerHeight < 500;
    const radius = timelineRadius(innerWidth, innerHeight);
    const width = radius * 2 + 96;
    const height = radius + 36;
    const cx = width / 2;
    const cy = height;
    this.art.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.root.style.width = `${width}px`;
    this.root.style.height = `${height}px`;

    const span = timelineSpan(launch.events.map((e) => e.time));
    const events = [...launch.events].sort((a, b) => a.time - b.time);
    const angles = spreadAngles(events.map((event) => eventAngle(event.time, launch.clock, span)), 0.27, 1.34);
    const sides = angles.map((angle) => (Math.abs(angle) < 0.6 ? 0 : Math.sign(angle)));
    const labels = spreadLabels(angles.map((angle, i) => arcPoint(cx, cy, radius + (sides[i] ? 16 : 22), angle)), sides, 14, narrow ? 52 : 82);
    const marks = events.map((event, i) => {
      const info = EVENTS[event.id];
      const p = arcPoint(cx, cy, radius, angles[i]!);
      const side = sides[i]!;
      const text = labels[i]!;
      const anchor = side > 0 ? 'start' : side < 0 ? 'end' : 'middle';
      const waiting = launch.waitingFor === event.id;
      const size = event.needsPlayer ? 6 : 4;
      return `<g class="mark${event.done ? ' done' : ''}${waiting ? ' waiting' : ''}">
        <circle cx="${p.x}" cy="${p.y}" r="${size}"/>${event.done ? `<circle class="dot" cx="${p.x}" cy="${p.y}" r="2"/>` : ''}
        <text x="${text.x}" y="${text.y + 4}" style="text-anchor:${anchor}">${narrow ? SHORT_LABELS[event.id] : info.label}</text></g>`;
    });
    setHtml(this.art, `
      <path class="track" d="M${cx - radius} ${cy}A${radius} ${radius} 0 0 1 ${cx + radius} ${cy}"/>
      <path class="past" d="M${cx - radius} ${cy}A${radius} ${radius} 0 0 1 ${cx} ${cy - radius}"/>
      <path class="now" d="M${cx} ${cy - radius - 8}v16"/>${marks.join('')}
      <text class="clock" x="${cx}" y="${cy - radius + 36}">${formatClock(launch.clock)}</text>`);

    const waiting = launch.waitingFor;
    this.button.hidden = waiting === null;
    if (waiting) {
      const info = EVENTS[waiting];
      setHtml(this.button, `${icon(info.icon)}<span>${info.button}</span>`);
    }
    return true;
  }
}
