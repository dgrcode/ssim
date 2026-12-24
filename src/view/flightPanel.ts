import { Quaternion, Vector3 } from 'three';
import { BOOSTER_NOZZLES, SHIP_NOZZLES } from '../core/nozzles';
import { SITES } from '../core/sites';
import type { GameContext, LaunchEventId } from '../core/types';
import { el, setHtml } from './dom';
import { formatClock, formatDistance, formatSpeed } from './format';
import { attitudeDial, engineDial, valueDial } from './gauges';
import { icon, type IconName } from './icons';
import { arcPoint, eventAngle, flatArc, panelLayout, placeLabels, spreadAngles, timelineSpan, type PanelLayout } from './timeline';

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

/** What the panel uses of the screen, in px. */
export interface PanelState {
  height: number;
  timeline: boolean;
  stacked: boolean;
}

/** The instrument panel at the bottom of the screen: the engines, the attitude, the speed, and the altitude, below an arc. During a launch, the arc is the timeline, with the launch button. */
export class FlightPanel {
  readonly root: HTMLElement;
  private gauges: Record<'engines' | 'attitude' | 'speed' | 'altitude', SVGSVGElement>;
  private art: SVGSVGElement;
  private button: HTMLButtonElement;
  private count: HTMLElement;
  /** The time in ms until which the timeline stays after the launch. */
  private until = 0;

  constructor(parent: HTMLElement, onPress: () => void) {
    this.root = el('div', 'flight-panel', parent);
    const svg = (box: HTMLElement) => box.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    const gauge = (box: HTMLElement) => {
      const art = svg(box);
      art.setAttribute('viewBox', '0 0 120 120');
      return art;
    };
    const timeline = el('div', 'timeline', this.root);
    const left = el('div', 'gauges', this.root);
    const right = el('div', 'gauges', this.root);
    this.gauges = { engines: gauge(left), attitude: gauge(left), speed: gauge(right), altitude: gauge(right) };
    this.art = svg(timeline);
    this.button = el('button', 'launch-btn nav', this.root);
    this.button.dataset.key = 'launch';
    this.button.dataset.primary = '';
    this.button.addEventListener('click', onPress);
    this.count = el('div', 'countdown', parent);
  }

  /** Returns `null` while the panel is not on the screen. The timeline stays for some seconds after the ship is in orbit. `inCockpit` is true when the screens of the cockpit show the same data. */
  update(ctx: GameContext, inCockpit: boolean): PanelState | null {
    const { launch, phase } = ctx.state;
    const launching = phase === 'launchpad' || phase === 'ascent';
    if (launching && !launch.events.some((e) => e.id === 'orbit' && e.done)) this.until = performance.now() + LINGER_MS;
    const planned = launch.events.length > 0 && (launching || phase === 'space') && performance.now() < this.until;
    const visible = launching || planned || (!inCockpit && (phase === 'space' || phase === 'landing' || phase === 'landed'));
    this.root.hidden = !visible;
    this.count.hidden = !(planned && phase === 'launchpad' && launch.waitingFor === null && launch.clock < 0);
    if (!visible) return null;
    if (!this.count.hidden) setHtml(this.count, `<b>${Math.ceil(-launch.clock)}</b>`);

    const layout = panelLayout(innerWidth, innerHeight, planned);
    this.root.classList.toggle('stacked', layout.stacked);
    this.root.style.height = `${layout.height}px`;
    this.root.style.setProperty('--gauge', `${layout.gauge}px`);
    this.drawGauges(ctx);
    this.drawArc(ctx, layout, planned);

    const waiting = launch.waitingFor;
    this.button.hidden = !planned || waiting === null;
    if (waiting) {
      const info = EVENTS[waiting];
      setHtml(this.button, `${icon(info.icon)}<span>${info.button}</span>`);
    }
    return { height: layout.height, timeline: planned, stacked: layout.stacked };
  }

  private drawGauges(ctx: GameContext): void {
    const { ship, booster, environment, time } = ctx.state;
    const body = ctx.bodies[ship.referenceBody];
    const stage = booster.attached ? booster : ship;
    setHtml(this.gauges.engines, booster.attached ? engineDial(BOOSTER_NOZZLES, booster.throttle, booster.fuel) : engineDial(SHIP_NOZZLES, ship.throttle, null));

    const up = ship.position.clone().sub(ctx.ephemeris.position(body.id, time, new Vector3())).normalize();
    const north = new Vector3(0, 1, 0).applyQuaternion(ctx.ephemeris.orientation(body.id, time, new Quaternion())).projectOnPlane(up).normalize();
    setHtml(this.gauges.attitude, attitudeDial({ orientation: ship.orientation, up, north, stacked: booster.attached, throttle: stage.throttle }));

    const orbit = SITES[body.id]?.orbitAltitude ?? body.radius;
    const orbitSpeed = Math.sqrt(body.mu / (body.radius + orbit));
    setHtml(this.gauges.speed, valueDial('SPEED', formatSpeed(environment.speed), environment.speed / orbitSpeed, environment.alerts.aerodynamic));
    setHtml(this.gauges.altitude, valueDial('ALTITUDE', formatDistance(environment.altitude), environment.altitude / orbit));
  }

  private drawArc(ctx: GameContext, layout: PanelLayout, planned: boolean): void {
    const { height, top, rise, span: reach } = layout;
    const width = innerWidth;
    this.art.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const { cx, cy, radius } = flatArc(width, rise, top);
    const arc = (from: string, x: number, y: number) => `${from}A${radius} ${radius} 0 0 1 ${x} ${y}`;
    const edge = top + rise;
    setHtml(this.art, `<defs><linearGradient id="panel-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#040507" stop-opacity="0.5"/><stop offset="1" stop-color="#040507" stop-opacity="0.88"/></linearGradient></defs>
      <path class="under" d="${arc(`M0 ${edge}`, width, edge)}V${height}H0Z"/><path class="track" d="${arc(`M0 ${edge}`, width, edge)}"/>
      ${planned ? `<path class="past" d="${arc(`M0 ${edge}`, cx, top)}"/>${this.events(ctx, cx, cy, radius, reach, top)}` : ''}`);
  }

  private events(ctx: GameContext, cx: number, cy: number, radius: number, reach: number, top: number): string {
    const { launch } = ctx.state;
    const short = reach < 260;
    const low = top < 30;
    const scale = Math.asin(reach / radius) / (Math.PI / 2);
    const events = [...launch.events].sort((a, b) => a.time - b.time);
    const span = timelineSpan(events.map((e) => e.time));
    const angles = spreadAngles(events.map((event) => eventAngle(event.time, launch.clock, span)), short ? 0.13 : 0.06, Math.PI / 2);
    const marks = angles.map((angle) => arcPoint(cx, cy, radius, angle * scale));
    const labels = placeLabels(marks, short ? 42 : 94, cx, short ? 66 : 110);
    const html = events.map((event, i) => {
      const p = marks[i]!;
      const text = labels[i]!;
      const waiting = launch.waitingFor === event.id;
      return `<g class="mark${event.done ? ' done' : ''}${waiting ? ' waiting' : ''}">
        <circle cx="${p.x}" cy="${p.y}" r="${event.needsPlayer ? 6 : 4}"/>${event.done ? `<circle class="dot" cx="${p.x}" cy="${p.y}" r="2"/>` : ''}
        <text x="${text.x}" y="${text.y}">${short ? SHORT_LABELS[event.id] : EVENTS[event.id].label}</text></g>`;
    });
    return `<path class="now" d="M${cx} ${top - 7}v14"/>${html.join('')}<text class="clock${low ? ' low' : ''}" x="${cx}" y="${top + (low ? 31 : 48)}">${formatClock(launch.clock)}</text>`;
  }
}
