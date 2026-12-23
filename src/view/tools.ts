import credits from '../../CREDITS.md?raw';
import { el, escapeHtml, setHtml } from './dom';
import { icon } from './icons';

/** The key of the audio module for its mute setting. See `src/audio/index.ts`. */
const MUTE_STORAGE_KEY = 'ssim-muted';

function storedMute(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Converts the table of CREDITS.md to HTML. */
export function creditsHtml(markdown: string): string {
  const text = (cell: string) => escapeHtml(cell.trim().replaceAll('`', ''))
    .replace(/https:\/\/[^\s)]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`)
    .replace('CC BY 4.0', '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>');
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|[\s-|]+$/.test(line))
    .slice(1)
    .map((line) => {
      const [file = '', source = '', author = '', license = ''] = line.split('|').slice(1);
      return `<li><b>${text(author)}</b> · ${text(license)}<br>${text(source)}<br><small>${text(file)}</small></li>`;
    })
    .join('');
}

/** The mute button, and the credits button of the first screen. */
export class Tools {
  private bar: HTMLElement;
  private mute: HTMLButtonElement;
  private credits: HTMLButtonElement;
  private panel: HTMLElement;
  private muted = storedMute();

  constructor(parent: HTMLElement) {
    this.bar = el('div', 'tools', parent);
    this.credits = this.button('credits', () => (this.panel.hidden = false));
    this.credits.innerHTML = `${icon('info')}<span>Credits</span>`;
    this.mute = this.button('mute', () => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', key: 'm' })));
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyM' || e.repeat || e.metaKey || e.ctrlKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      this.muted = !this.muted;
      this.paint();
    });
    this.panel = el('div', 'credits-panel panel', parent, `<div class="popup-head">${icon('info')}<span>Credits</span>
      <button class="btn nav" data-key="credits-close" data-primary>${icon('close')}<span>Close</span></button></div>
      <ul>${creditsHtml(credits)}</ul>`);
    this.panel.hidden = true;
    this.panel.querySelector('button')!.addEventListener('click', () => this.close());
    this.paint();
  }

  private button(key: string, run: () => void): HTMLButtonElement {
    const button = el('button', 'btn tool nav', this.bar);
    button.dataset.key = key;
    button.addEventListener('click', run);
    return button;
  }

  private paint(): void {
    setHtml(this.mute, `${icon(this.muted ? 'muted' : 'sound')}<span>${this.muted ? 'Audio off' : 'Audio on'}</span>`);
  }

  /** The open credits panel, or `null`. */
  get overlay(): HTMLElement | null {
    return this.panel.hidden ? null : this.panel;
  }

  close(): void {
    this.panel.hidden = true;
  }

  update(firstScreen: boolean): void {
    this.credits.hidden = !firstScreen;
    if (!firstScreen) this.close();
    this.bar.classList.toggle('first', firstScreen);
  }
}
