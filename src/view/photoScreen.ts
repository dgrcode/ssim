import { el, escapeHtml, setHtml } from './dom';
import { formatFarDistance } from './format';
import { icon, type IconName } from './icons';
import { LENS_RANGE, type Lens, type LensKey } from './photoLens';

/** The part of a slider that one press of a direction moves. */
const NUDGE = 0.04;

const SLIDERS: readonly (readonly [key: LensKey, icon: IconName, label: string])[] = [
  ['iso', 'iso', 'ISO'],
  ['shutter', 'time', 'Shutter'],
  ['aperture', 'aperture', 'Aperture'],
  ['focal', 'zoom', 'Zoom'],
  ['focus', 'focus', 'Focus'],
];

const HELP = {
  outside: [['Click', 'Focus'], ['Drag', 'Orbit'], ['Shift', 'Turn, up, down'], ['W A S D', 'Move'], ['Q E', 'Roll'], ['Scroll', 'Closer']],
  inside: [['Click', 'Focus'], ['Drag', 'Turn'], ['Q E', 'Roll']],
} as const;

/** The place of a value on its slider, from 0 to 1. All sliders except the focus are logarithmic. */
export function sliderPlace(key: LensKey, value: number): number {
  const [min, max] = LENS_RANGE[key];
  return key === 'focus' ? value : Math.log(value / min) / Math.log(max / min);
}

export function sliderValue(key: LensKey, place: number): number {
  const [min, max] = LENS_RANGE[key];
  return key === 'focus' ? place : min * (max / min) ** place;
}

function twoDigits(value: number): number {
  const unit = 10 ** Math.floor(Math.log10(value) - 1);
  return Math.round(value / unit) * unit;
}

/** The text of a setting. `focus` is the sharp distance in m. */
export function formatLens(key: LensKey, lens: Lens, focus: number): string {
  if (key === 'iso') return String(twoDigits(lens.iso));
  if (key === 'aperture') return `f/${lens.aperture < 10 ? lens.aperture.toFixed(1) : Math.round(lens.aperture)}`;
  if (key === 'focal') return `${Math.round(lens.focal)} mm`;
  if (key === 'shutter') return lens.shutter >= 0.3 ? `${lens.shutter.toFixed(1)} s` : `1/${twoDigits(1 / lens.shutter)} s`;
  if (focus === Infinity) return '∞';
  return focus < 10 ? `${focus.toFixed(1)} m` : formatFarDistance(focus);
}

export interface PhotoScreenOptions {
  change(key: LensKey, value: number): void;
  /** Shows or hides the label of an object, or of `all` or `none` of them. */
  label(id: string): void;
  take(): void;
  reset(): void;
  exit(): void;
}

export type PictureKind = 'photo' | 'fine';

const PICTURES: Record<PictureKind, string> = { photo: 'Photo', fine: 'HQ render' };

/** The controls of the photo mode. */
export class PhotoScreen {
  readonly root: HTMLElement;
  private panel: HTMLElement;
  private labels: HTMLElement;
  private help: HTMLElement;
  private shutter: HTMLButtonElement;
  private pictures: Record<PictureKind, HTMLAnchorElement>;
  private rows = new Map<LensKey, { input: HTMLInputElement; value: HTMLElement }>();

  constructor(parent: HTMLElement, private options: PhotoScreenOptions) {
    this.root = el('div', 'photo-screen', parent);
    this.root.hidden = true;
    this.panel = el('div', 'photo-panel panel', this.root, `<div class="popup-head">${icon('camera')}<span>Photo</span></div>`);
    for (const [key, name, label] of SLIDERS) {
      const row = el('label', 'photo-slider', this.panel, `${icon(name)}<span>${label}</span><b></b>`);
      const input = el('input', 'nav', row);
      Object.assign(input, { type: 'range', min: '0', max: '1', step: '0.001' });
      input.dataset.key = `lens-${key}`;
      input.addEventListener('input', () => options.change(key, sliderValue(key, Number(input.value))));
      // The keys that move the camera do not work while an input has the focus. See `InputController`.
      input.addEventListener('change', () => input.blur());
      this.rows.set(key, { input, value: row.querySelector('b')! });
    }
    this.button(this.panel, 'photo-reset', 'back', 'Reset', () => options.reset());
    this.labels = el('div', 'photo-labels', this.panel);
    this.labels.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-label]')?.dataset.label;
      if (id) options.label(id);
    });

    const bar = el('div', 'photo-bar', this.root);
    this.button(bar, 'photo-panel', 'menu', 'Settings', () => (this.panel.hidden = !this.panel.hidden));
    this.shutter = this.button(bar, 'photo-take', 'camera', 'Take photo', () => options.take());
    this.shutter.classList.add('primary');
    this.button(bar, 'photo-exit', 'close', 'Exit', () => options.exit());
    this.help = el('div', 'photo-help', this.root);

    const strip = el('div', 'photo-pictures', this.root);
    const picture = (kind: PictureKind) => {
      const link = el('a', 'photo-picture nav', strip, `<img alt=""><i></i><span>${PICTURES[kind]}</span>`);
      link.dataset.key = `picture-${kind}`;
      link.hidden = true;
      return link;
    };
    this.pictures = { photo: picture('photo'), fine: picture('fine') };
  }

  private button(parent: HTMLElement, key: string, name: IconName, label: string, run: () => void): HTMLButtonElement {
    const button = el('button', 'btn nav', parent, `${icon(name)}<span>${label}</span>`);
    button.dataset.key = key;
    button.addEventListener('click', run);
    return button;
  }

  /** `inside` is true when the camera is in the helmet or in the cabin. */
  open(inside: boolean): void {
    setHtml(this.help, HELP[inside ? 'inside' : 'outside'].map(([key, text]) => `<span><kbd>${key}</kbd>${text}</span>`).join(''));
    this.root.hidden = false;
  }

  /** Moves the slider with the focus. Returns false when the focus is not on a slider. */
  nudge(focusKey: string | null, step: 1 | -1): boolean {
    const key = SLIDERS.find(([k]) => `lens-${k}` === focusKey)?.[0];
    if (!key) return false;
    const place = Number(this.rows.get(key)!.input.value) + step * NUDGE;
    this.options.change(key, sliderValue(key, Math.max(0, Math.min(1, place))));
    return true;
  }

  update(lens: Lens, focus: number, labels: readonly { id: string; name: string; on: boolean }[], busy: boolean): void {
    for (const [key, { input, value }] of this.rows) {
      input.value = String(sliderPlace(key, lens[key]));
      const text = formatLens(key, lens, focus);
      if (value.textContent !== text) value.textContent = text;
    }
    const chip = (id: string, name: string, on: boolean) => `<button class="photo-chip nav${on ? ' on' : ''}" data-key="label-${id}" data-label="${id}" aria-pressed="${on}">${escapeHtml(name)}</button>`;
    setHtml(this.labels, `<div class="photo-title">${icon('label')}<span>Labels</span>${chip('all', 'All', false)}${chip('none', 'None', false)}</div>${labels.map(({ id, name, on }) => chip(id, name, on)).join('')}`);
    this.panel.inert = busy;
    this.shutter.disabled = busy;
  }

  flash(): void {
    const flash = el('div', 'photo-flash', this.root);
    flash.addEventListener('animationend', () => flash.remove());
  }

  /** Shows how much of a picture is complete, from 0 to 1. */
  showProgress(kind: PictureKind, part: number): void {
    const link = this.pictures[kind];
    link.hidden = false;
    link.classList.add('waits');
    link.style.setProperty('--part', String(part));
  }

  /** Shows a finished picture and saves it as a file. */
  showPicture(kind: PictureKind, url: string, file: string): void {
    const link = this.pictures[kind];
    link.hidden = false;
    link.classList.remove('waits');
    link.querySelector('img')!.src = url;
    Object.assign(link, { href: url, download: file, title: file });
    link.click();
  }

  clearPictures(): void {
    for (const link of Object.values(this.pictures)) {
      link.hidden = true;
      link.classList.remove('waits');
      link.removeAttribute('href');
      link.querySelector('img')!.removeAttribute('src');
    }
  }
}
