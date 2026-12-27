import { Vector3 } from 'three';
import type { AlertLevel, BodyData, BodyId, GameContext, TimeLimitReason } from '../core/types';
import { el, setHtml } from './dom';
import { formatFarDistance } from './format';
import { icon, type IconName } from './icons';
import type { InputController } from './input';
import { FlightPanel } from './flightPanel';
import { TIME_SCALES } from './mapping';
import type { Rect } from './markers';
import { COLORS, OrbitMap } from './orbitMap';
import { buildReadouts, outsideGases, type Readout, type ReadoutId } from './readouts';
import { canFastTravel, canFlyManually, showsAutopilot } from './shots';
import { bodySystems, openSystem, systemOf } from './targets';
import { textSvg } from './strokeFont';

export type Menu = 'target' | 'time' | null;

interface Action {
  key: string;
  icon: IconName;
  label: string;
  run: () => void;
  primary?: boolean;
  disabled?: boolean;
  on?: boolean;
}

export const BODY_ICONS: Partial<Record<string, IconName>> = {
  sun: 'sun', earth: 'earth', moon: 'moon', mars: 'mars', mercury: 'mercury', venus: 'venus', jupiter: 'jupiter', saturn: 'planet', uranus: 'icegiant', neptune: 'icegiant',
  phobos: 'phobos', deimos: 'deimos', io: 'io', europa: 'europa', ganymede: 'ganymede', callisto: 'callisto', mimas: 'mimas', enceladus: 'enceladus', tethys: 'tethys', dione: 'dione', rhea: 'rhea', titan: 'titan', iapetus: 'iapetus', miranda: 'miranda', ariel: 'ariel', umbriel: 'umbriel', titania: 'titania', oberon: 'oberon', triton: 'triton', pluto: 'pluto', charon: 'charon',
};
const bodyIcon = ({ id, kind }: BodyData): IconName => BODY_ICONS[id] ?? (kind === 'moon' ? 'moon' : 'planet');
const ALERTS = [
  ['pressure', 'pressure', 'External pressure'],
  ['temperature', 'temperature', 'Thermal'],
  ['aerodynamic', 'speed', 'Dynamic pressure'],
  ['atmosphere', 'air', 'Atmosphere'],
] as const;
const LIMIT_WORD: Record<TimeLimitReason, string> = {
  launch: 'launch', separation: 'stage separation', booster: 'booster return', orbit: 'orbit', arrival: 'arrival', surface: 'near surface', manual: 'manual flight', landing: 'landing',
};
const LEVEL_WORD: Record<Exclude<AlertLevel, 'normal'>, string> = { warning: 'Caution', critical: 'Warning', failure: 'Limit exceeded' };
const SHIP_PANELS: [ReadoutId[], ReadoutId[]] = [['temperature', 'pressure', 'air', 'gravity'], ['speed', 'altitude', 'distance', 'arrival', 'escape', 'radio']];
const SUIT_PANELS: [ReadoutId[], ReadoutId[]] = [['temperature', 'pressure', 'air'], ['gravity', 'radio']];

/** `button` and `select` also find the controls that are not in the HUD. */
const INTERFACE_PARTS = 'button, select, .photo-panel, .photo-picture, .readout, .orbit-map, .top > *, .keys, .autopilot, .crash, .countdown, .flight-panel, .popup, .stick';

const KEYS = [[['W', 'A', 'S', 'D'], 'Turn'], [['Q', 'E'], 'Roll'], [['SHIFT'], 'Engines'], [[',', '.'], 'Time']] as const;

/** The flight and suit indicators, the menus, and the touch controls. */
export class Hud {
  readonly root: HTMLElement;
  menu: Menu = null;
  /** The system whose moons the target list shows. */
  private system: BodyId | null = null;
  readonly popup: HTMLElement;
  private left: HTMLElement;
  private right: HTMLElement;
  private top: HTMLElement;
  private autopilot: HTMLElement;
  private crash: HTMLElement;
  private dock: HTMLElement;
  /** The keys for manual flight. */
  private keys: HTMLElement;
  private touch: HTMLElement;
  private panel: FlightPanel;
  private orbit: OrbitMap;
  /** The height in px that the instrument panel uses at the bottom of the screen. */
  band = 0;
  private actions = new Map<string, Action>();
  /** True when the game uses less than the time speed that the player chose. */
  private limited = false;
  private lastScale = 1;

  constructor(private ctx: GameContext, parent: HTMLElement, private input: InputController, private onView: () => void, private onPhoto: () => void) {
    this.root = el('div', 'hud', parent);
    this.left = el('div', 'readouts left', this.root);
    this.right = el('div', 'readouts right', this.root);
    this.orbit = new OrbitMap(this.root);
    this.top = el('div', 'top', this.root);
    this.autopilot = el('div', 'autopilot', this.root, `${icon('cockpit')}<span>AUTOPILOT</span>`);
    this.crash = el('div', 'crash', this.root, `${icon('stop')}<span><b>SAFETY HOLD</b>Automatic stop · Crew safe</span>`);
    this.panel = new FlightPanel(this.root, () => ctx.bus.send('action'));
    this.dock = el('div', 'dock', this.root);
    this.keys = el('div', 'keys', this.root, KEYS.map(([keys, label]) => `<span>${keys.map((key) => `<kbd>${key}</kbd>`).join('')}${label}</span>`).join(''));
    this.popup = el('div', 'popup panel', this.root);
    this.popup.hidden = true;
    this.touch = this.createTouch();
    this.root.addEventListener('click', (e) => {
      const key = (e.target as HTMLElement).closest<HTMLElement>('[data-run]')?.dataset.run;
      if (key) this.actions.get(key)?.run();
    });
  }

  /** A time speed that goes up toward the choice of the player is not a limit. */
  private isTimeLimited(scale: number, target: number): boolean {
    const rising = scale > this.lastScale * 1.001;
    this.lastScale = scale;
    this.limited = scale < target * 0.9 && !rising;
    return this.limited;
  }

  private createTouch(): HTMLElement {
    const touch = el('div', 'touch', this.root);
    const stick = el('div', 'stick', touch, '<i></i>');
    const knob = stick.firstElementChild as HTMLElement;
    const move = (e: PointerEvent) => {
      if (!stick.hasPointerCapture(e.pointerId)) return;
      const rect = stick.getBoundingClientRect();
      let x = (e.clientX - rect.left - rect.width / 2) / (rect.width / 2);
      let y = (e.clientY - rect.top - rect.height / 2) / (rect.height / 2);
      const length = Math.max(1, Math.hypot(x, y));
      x /= length;
      y /= length;
      knob.style.transform = `translate(${x * 34}px,${y * 34}px)`;
      Object.assign(this.input.touch, { moveX: x, moveForward: -y });
    };
    const stop = () => {
      knob.style.transform = '';
      Object.assign(this.input.touch, { moveX: 0, moveForward: 0 });
    };
    stick.addEventListener('pointerdown', (e) => {
      stick.setPointerCapture(e.pointerId);
      move(e);
    });
    stick.addEventListener('pointermove', move);
    stick.addEventListener('lostpointercapture', stop);
    const hold = (className: string, name: IconName, label: string, set: (down: boolean) => void) => {
      const button = el('button', `hold ${className}`, touch, `${icon(name)}<span>${label}</span>`);
      button.addEventListener('pointerdown', (e) => {
        button.setPointerCapture(e.pointerId);
        set(true);
      });
      button.addEventListener('lostpointercapture', () => set(false));
      return button;
    };
    hold('thrust', 'thrust', 'Thrust', (down) => (this.input.touch.thrust = down ? 1 : 0));
    hold('jump', 'takeoff', 'Jump', (down) => (this.input.touchJump = down));
    hold('climb', 'jetpack', 'Up', (down) => (this.input.touchJump = down));
    hold('brake', 'stop', 'Brake', (down) => (this.input.touchJump = down));
    return touch;
  }

  openMenu(menu: Menu): void {
    this.menu = this.menu === menu ? null : menu;
    this.popup.hidden = this.menu === null;
    if (!this.menu) return;
    if (this.menu === 'target') {
      const { state, bodies } = this.ctx;
      this.system = openSystem(this.systems(), bodies, state.target, state.ship.referenceBody);
    }
    this.drawMenu();
    this.popup.querySelector('[data-primary]')?.scrollIntoView({ block: 'nearest' });
  }

  private systems() {
    const { state, bodies, ephemeris } = this.ctx;
    const at = (id: BodyId) => ephemeris.position(id, state.time, new Vector3());
    return bodySystems(bodies, (from, to) => at(from).distanceTo(at(to)));
  }

  /** True when the view is from the eyes of a person. The controls then look like light on a glass. */
  private projected = false;

  private label(text: string): string {
    return `<span>${text}</span>${this.projected ? textSvg(text.toUpperCase(), 9, 1.2) : ''}`;
  }

  private button(action: Action, extra = ''): string {
    this.actions.set(action.key, action);
    return `<button class="btn nav${action.primary ? ' primary' : ''}${action.on ? ' on' : ''} ${extra}" data-run="${action.key}" data-key="${action.key}" ${action.primary ? ' data-primary' : ''}${action.disabled ? ' disabled' : ''}>${icon(action.icon)}${this.label(action.label)}</button>`;
  }

  private drawMenu(opened = false): void {
    const { state, bus } = this.ctx;
    const close = () => this.openMenu(this.menu);
    const closeButton = this.button({ key: 'menu-close', icon: 'close', label: 'Close', run: close }, 'close');
    this.popup.classList.toggle('targets', this.menu === 'target');
    if (this.menu === 'target') {
      const none = this.button({ key: 'target-none', icon: 'trash', label: 'Clear', disabled: state.target === null, run: () => { bus.send('setTarget', { body: null }); close(); } }, 'close');
      setHtml(this.popup, `<div class="popup-head">${icon('target')}<span>Select target</span>${none}${closeButton}</div>${this.targetList(close, opened)}`);
    } else if (this.menu === 'time') {
      const speeds = TIME_SCALES.map((scale) => {
        const key = `time-${scale}`;
        this.actions.set(key, { key, icon: 'time', label: '', run: () => { bus.send('setTimeScale', { scale }); close(); } });
        const on = state.timeScaleTarget === scale;
        return `<button class="card nav${on ? ' on' : ''}" data-run="${key}" data-key="${key}"${on ? ' data-primary' : ''}><b>×${scale.toLocaleString('en-US')}</b></button>`;
      });
      setHtml(this.popup, `<div class="popup-head">${icon('time')}<span>Time acceleration</span>${closeButton}</div><div class="cards speeds">${speeds.join('')}</div>`);
    }
  }

  /** The Sun and the planets in a row, and below it the planet and the moons of the open system. */
  private targetList(close: () => void, opened: boolean): string {
    const { state, bus, bodies, ephemeris } = this.ctx;
    const { target } = state;
    const ship = state.ship.referenceBody;
    const systems = this.systems();
    const open = systems.find((s) => s.head.id === this.system && s.moons.length > 0);
    const row = open ? [open.head, ...open.moons] : [];
    const primary = row.find((b) => b.id === target) ?? (target ? bodies[target] : row.find((b) => b.id !== ship));
    const primaryKey = primary ? `${row.includes(primary) || !systems.some((s) => s.head.id === primary.id && s.moons.length) ? 'target' : 'system'}-${primary.id}` : `system-${systemOf(ship, bodies)}`;
    const select = (body: BodyData) => () => { bus.send('setTarget', { body: body.id }); close(); };
    const card = (key: string, body: BodyData, run: () => void, className: string, below: string) => {
      this.actions.set(key, { key, icon: 'target', label: body.name, run });
      return `<button class="card nav ${className}" data-run="${key}" data-key="${key}" aria-label="${body.name}" style="--body:${COLORS[body.id] ?? 'currentColor'}"${key === primaryKey ? ' data-primary' : ''}>
        ${icon(bodyIcon(body), 'ico body')}<b>${body.name}</b>${below}</button>`;
    };
    const here = (there: boolean) => (there ? icon('rocket', 'ico here') : '');
    const aimed = (there: boolean) => (there ? icon('target', 'ico aimed') : '');
    const heads = systems.map(({ head, moons }) => {
      const isOpen = open?.head.id === head.id;
      const isTarget = target !== null && (target === head.id || (!isOpen && systemOf(target, bodies) === head.id));
      const home = systemOf(ship, bodies) === head.id;
      const below = `<i class="dots">${'<u></u>'.repeat(moons.length)}</i>${here(home)}${aimed(isTarget)}`;
      const className = `head${isTarget ? ' on' : ''}${isOpen ? ' open' : ''}`;
      if (moons.length === 0) return card(`target-${head.id}`, head, select(head), className, below);
      return card(`system-${head.id}`, head, () => {
        this.system = head.id;
        this.drawMenu(true);
      }, className, below);
    });
    const cards = row.map((body) => {
      const distance = ephemeris.position(body.id, state.time, new Vector3()).distanceTo(state.ship.position) - body.radius;
      const at = ship === body.id && distance < body.radius;
      const below = `<span>${at ? 'HERE' : formatFarDistance(Math.max(0, distance))}</span>${here(ship === body.id)}${aimed(target === body.id)}`;
      return card(`target-${body.id}`, body, select(body), target === body.id ? 'on' : '', below);
    });
    return `<div class="systems">${heads.join('')}</div>${cards.length ? `<div class="cards system${opened ? ' opened' : ''}">${cards.join('')}</div>` : ''}`;
  }

  private dockActions(): Action[] {
    const { state, bus, bodies } = this.ctx;
    const view: Action = {
      key: 'view', icon: 'eye', run: this.onView,
      label: state.view === 'first-person' ? 'External view' : state.phase === 'surface' ? 'Helmet view' : 'Cabin view',
    };
    const time: Action = {
      key: 'time', icon: this.limited ? 'slow' : 'time', run: () => this.openMenu('time'),
      label: `Time ×${state.timeScaleTarget}`,
    };
    const photo: Action = { key: 'photo', icon: 'camera', label: 'Photo', run: this.onPhoto };
    const target: Action = { key: 'target', icon: 'target', label: 'Target', run: () => this.openMenu('target') };
    switch (state.phase) {
      case 'launchpad':
      case 'ascent':
        return [view, photo, time];
      case 'space': {
        if (this.root.classList.contains('with-timeline')) return [view, photo, time];
        const landing = bodies[state.target ?? state.ship.referenceBody];
        const fast = state.ship.fastTravel > 0;
        return [
          view,
          photo,
          target,
          ...(fast || canFastTravel(state.target, state.ship.referenceBody, bodies)
            ? [{ key: 'fast', icon: 'fast', label: fast ? 'End fast travel' : 'Fast travel 0.1 c', on: fast, run: () => bus.send('toggleFastTravel') } as const]
            : []),
          { key: 'land', icon: 'land', label: `Land · ${landing.name}`, disabled: !landing.hasSolidSurface, run: () => bus.send('land') },
          time,
        ];
      }
      case 'landing':
        return [view, photo, target, time];
      case 'landed':
        return [
          view,
          photo,
          target,
          { key: 'exit', icon: 'exit', label: 'Exit vehicle', primary: true, run: () => bus.send('exitShip') },
          { key: 'takeoff', icon: 'takeoff', label: 'Takeoff', run: () => bus.send('takeOff') },
          time,
        ];
      case 'surface':
        if (state.captain.quad === 'driving') return [view, photo, { key: 'quad', icon: 'quad', label: 'Leave quad', primary: true, run: () => bus.send('toggleQuad') }, time];
        if (state.captain.jetpack === 'flying' || state.captain.jetpack === 'landing') {
          const down = state.captain.jetpack === 'landing';
          return [view, photo, { key: 'jetpack', icon: down ? 'jetpack' : 'land', label: down ? 'Fly on' : 'Land', primary: true, run: () => bus.send('toggleJetpack') }, time];
        }
        return [
          view,
          photo,
          ...(state.captain.jetpack === 'ready' ? [{ key: 'jetpack', icon: 'jetpack', label: 'Jetpack', run: () => bus.send('toggleJetpack') } as const] : []),
          ...(state.captain.quad === 'near' ? [{ key: 'quad', icon: 'quad', label: 'Drive quad', primary: true, run: () => bus.send('toggleQuad') } as const] : []),
          { key: 'enter', icon: 'enter', label: 'Board vehicle', primary: state.captain.quad === null, run: () => bus.send('enterShip') },
          time,
        ];
      default:
        return [];
    }
  }

  private readout(item: Readout, gases = ''): string {
    const alert = item.level === 'normal' ? '' : icon(item.level, 'ico alert-shape');
    return `<div class="readout ${item.level} r-${item.id}">
      ${icon(item.icon)}<div><small>${item.label}</small><span><b>${item.value}</b> ${item.unit}</span>${gases}</div>${alert}</div>`;
  }

  /** The areas of all interface parts that are visible, of all modules. Marker labels must not cover them. */
  blockedAreas(): Rect[] {
    return [...document.querySelectorAll(INTERFACE_PARTS)].flatMap((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility !== 'hidden' ? [r] : [];
    });
  }

  /** `inCockpit` is true when the camera is at the pilot eye. */
  update(ctx: GameContext, inCockpit: boolean): void {
    const { state, bodies } = ctx;
    const hidden = state.phase === 'crew' || state.phase === 'boarding';
    this.root.hidden = hidden;
    if (hidden) {
      this.band = 0;
      this.openMenu(null);
      return;
    }
    const onFoot = state.phase === 'surface';
    const helmet = onFoot && state.view === 'first-person';
    this.root.dataset.phase = state.phase;
    this.root.classList.toggle('in-cockpit', inCockpit);
    this.root.classList.toggle('in-helmet', helmet);

    this.projected = helmet || inCockpit;
    this.root.classList.toggle('projected', this.projected);

    const panel = this.panel.update(ctx, inCockpit);
    this.band = panel?.height ?? 0;
    const launching = !!panel?.timeline;
    const dockAbove = !!panel && (panel.stacked || launching);
    this.root.classList.toggle('with-panel', !!panel);
    this.root.classList.toggle('with-timeline', launching);
    this.root.classList.toggle('dock-above', dockAbove);
    this.root.parentElement!.style.setProperty('--band', `${this.band}px`);

    const readouts = buildReadouts(state, bodies);
    const manual = canFlyManually(state) && !launching;
    this.keys.hidden = !manual || this.menu !== null;
    const gases = outsideGases(state);
    const gasHtml = gases.length ? `<div class="gases">${gases.map((g) => `<u>${g.name} ${g.percent}</u>`).join('')}</div>` : '';
    const [leftIds, rightIds] = onFoot ? SUIT_PANELS : SHIP_PANELS;
    const list = (ids: ReadoutId[]) => ids
      .filter((id) => !panel || (id !== 'speed' && id !== 'altitude'))
      .filter((id) => id !== 'escape' || (manual && state.ship.referenceBody !== 'sun'))
      .filter((id) => state.target !== null || (id !== 'distance' && id !== 'arrival'))
      .map((id) => this.readout(readouts[id], id === 'air' ? gasHtml : '')).join('');
    setHtml(this.left, list(leftIds));
    const driving = onFoot && state.captain.quad === 'driving';
    const flying = onFoot && (state.captain.jetpack === 'flying' || state.captain.jetpack === 'landing');
    setHtml(this.right, list(flying ? ['speed', 'altitude', ...rightIds] : driving ? ['speed', ...rightIds] : rightIds));

    this.orbit.update(ctx);
    this.orbit.root.style.top = `${Math.max(this.right.getBoundingClientRect().bottom, inCockpit ? 70 : 0)}px`;

    const chips = ALERTS.flatMap(([key, iconName, label]) => {
      const level = state.environment.alerts[key];
      if (level === 'normal') return [];
      const words = this.projected ? textSvg(`${LEVEL_WORD[level]} ${label}`.toUpperCase(), 9, 1.2) : '';
      return [`<div class="alert ${level}">${icon(level)}${icon(iconName)}<span><b>${LEVEL_WORD[level]}</b>${label}</span>${words}</div>`];
    });
    const scale = Math.round(state.timeScale).toLocaleString('en-US');
    const limited = this.isTimeLimited(state.timeScale, state.timeScaleTarget);
    if (limited) {
      chips.unshift(`<div class="chip slowed">${icon('slow')}<span><b>Time ×${scale}${state.timeLimitReason ? ` · Limit: ${LIMIT_WORD[state.timeLimitReason]}` : ''}</b>Selected ×${state.timeScaleTarget.toLocaleString('en-US')}</span></div>`);
    } else if (state.timeScaleTarget !== 1 || state.timeScale > 1.01) chips.unshift(`<div class="chip time">${icon('time')}TIME ×${scale}</div>`);
    if (state.ship.fastTravel > 0) chips.unshift(`<div class="chip fast">${icon('fast')}${state.ship.fastTravel >= 0.999 ? 'FAST TRAVEL 0.1 c' : 'FAST TRAVEL · VELOCITY CHANGE'}</div>`);
    setHtml(this.top, chips.join(''));

    this.autopilot.classList.toggle('show', showsAutopilot(state));
    this.crash.hidden = !state.ship.crashIndicator || onFoot;

    setHtml(this.dock, this.dockActions().map((a) => this.button(a)).join(''));

    const canTouch = state.phase === 'space' || state.phase === 'landing' || onFoot;
    this.touch.hidden = !canTouch;
    this.touch.classList.toggle('walking', onFoot);
    this.touch.classList.toggle('driving', driving);
    this.touch.classList.toggle('flying', flying);
  }
}
