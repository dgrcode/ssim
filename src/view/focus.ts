import { nextFocus, type Direction } from './nav';

/**
 * The focus of menus for a keyboard and a gamepad.
 * Each control has the class `nav` and a `data-key` that stays the same when the control is drawn again.
 */
export class Focus {
  key: string | null = null;

  constructor(private scope: () => HTMLElement) {}

  private controls(): HTMLElement[] {
    return [...this.scope().querySelectorAll<HTMLElement>('.nav')].filter((n) => n.offsetParent !== null && !(n as HTMLButtonElement).disabled);
  }

  private current(): HTMLElement | undefined {
    return this.controls().find((n) => n.dataset.key === this.key);
  }

  private first(): HTMLElement | undefined {
    const all = this.controls();
    return all.find((n) => 'primary' in n.dataset) ?? all[0];
  }

  set(key: string | null): void {
    this.key = key;
    this.paint();
  }

  move(direction: Direction): void {
    const all = this.controls();
    const index = all.findIndex((n) => n.dataset.key === this.key);
    if (index < 0) return this.set(this.first()?.dataset.key ?? null);
    const next = all[nextFocus(all.map((n) => n.getBoundingClientRect()), index, direction)];
    this.set(next?.dataset.key ?? null);
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  confirm(): void {
    (this.current() ?? this.first())?.click();
  }

  /** Shows the ring on the focused control. Call it after a control is drawn again. */
  paint(): void {
    for (const node of document.querySelectorAll('.nav.focused')) {
      if ((node as HTMLElement).dataset.key !== this.key) node.classList.remove('focused');
    }
    if (this.key !== null) this.current()?.classList.add('focused');
  }
}
