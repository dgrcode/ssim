import type { CrewMember, GameContext, PersonType } from '../core/types';
import { COUNTRIES } from './countries';
import { addMember, changeMember, defaultCaptain, defaultName, joinType, MAX_CREW, PERSON_TYPES, removeMember, splitType, type AgeGroup, type Sex } from './crew';
import { el, escapeHtml, flagUrl, setHtml } from './dom';
import { icon, personIcon } from './icons';

const code = (type: PersonType) => PERSON_TYPES.find((t) => t[0] === type)![2];
const countryName = (code: string) => COUNTRIES.find((c) => c[0] === code)?.[1] ?? code;

const AGES: readonly (readonly [AgeGroup, string])[] = [['adult', 'Adult'], ['teen', 'Teen'], ['kid', 'Child'], ['baby', 'Infant']];
const SEXES: readonly (readonly [Sex, string])[] = [['female', 'Female'], ['male', 'Male']];

/**
 * The crew selection. The panel shows the roster, and below it the fields of the selected member. It writes `ctx.state.crew` at each change and sends `crewReady` at the end.
 * The center of the screen stays free for the 3D people.
 */
export class CrewScreen {
  readonly root: HTMLElement;
  private title: HTMLElement;
  private list: HTMLElement;
  private editor: HTMLElement;
  private actions: HTMLElement;
  private flags: HTMLElement;
  private selected = '';
  private shown = '';
  /** The members whose name the player typed. */
  private named = new Set<string>();

  constructor(private ctx: GameContext, parent: HTMLElement) {
    this.root = el('div', 'crew-screen', parent);
    const sheet = el('div', 'crew-sheet panel', this.root);
    this.title = el('div', 'crew-title', sheet);
    this.list = el('div', 'crew-list', sheet);
    this.editor = el('div', 'crew-editor', sheet);
    this.actions = el('div', 'crew-actions', sheet);
    this.flags = el('div', 'flag-picker panel', this.root);
    this.flags.hidden = true;
    this.root.addEventListener('click', (e) => this.click(e));
    this.root.addEventListener('input', (e) => this.rename((e.target as HTMLInputElement).value.slice(0, 14)));
    this.root.addEventListener('focusout', (e) => {
      const input = e.target as HTMLInputElement;
      const member = this.member();
      if (input.tagName !== 'INPUT' || !member || member.name.trim()) return;
      input.value = defaultName(member.type, this.crew);
      this.rename(input.value);
      this.named.delete(member.id);
    });
  }

  /** Changes the name of the selected member and keeps all buttons in place, so that a click after typing is not lost. */
  private rename(name: string): void {
    this.named.add(this.selected);
    this.ctx.state.crew = changeMember(this.crew, this.selected, { name });
    this.shown = JSON.stringify(this.crew);
    this.list.querySelector('.member.on .who')!.textContent = name;
  }

  /** The open flag list, or `null`. */
  get overlay(): HTMLElement | null {
    return this.flags.hidden ? null : this.flags;
  }

  /** Closes the flag list. Returns false when it was not open. */
  back(): boolean {
    if (this.flags.hidden) return false;
    this.flags.hidden = true;
    return true;
  }

  private get crew(): CrewMember[] {
    return this.ctx.state.crew;
  }

  private member(): CrewMember | undefined {
    return this.crew.find((m) => m.id === this.selected) ?? this.crew[0];
  }

  private write(crew: CrewMember[]): void {
    this.ctx.state.crew = crew;
    this.render();
  }

  /** Call each frame while the screen is visible. */
  update(): void {
    if (this.crew.length === 0) {
      this.named.clear();
      this.write([defaultCaptain()]);
    }
    const signature = JSON.stringify(this.crew);
    if (signature !== this.shown && document.activeElement?.tagName !== 'INPUT') this.render();
  }

  private click(e: Event): void {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (!button) return;
    const { do: action, value = '' } = button.dataset;
    const member = this.member()!;
    if (action === 'age' || action === 'sex') {
      const now = splitType(member.type);
      const type = action === 'age' ? joinType(value as AgeGroup, now.sex ?? 'female') : joinType(now.age, value as Sex);
      if (type !== member.type) this.write(changeMember(this.crew, member.id, this.named.has(member.id) ? { type, name: member.name } : { type }));
    } else if (action === 'add') {
      const next = addMember(this.crew, 'adult-female', this.crew[0]!.country);
      this.selected = next[next.length - 1]!.id;
      this.write(next);
      this.list.querySelector('.member.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (action === 'select') {
      this.selected = value;
      this.render();
    } else if (action === 'remove') {
      const next = removeMember(this.crew, value);
      if (this.selected === value) this.selected = next[0]!.id;
      this.write(next);
    } else if (action === 'dice') {
      this.named.delete(member.id);
      this.write(changeMember(this.crew, member.id, { name: defaultName(member.type, this.crew) }));
    } else if (action === 'flags') {
      this.openFlags(member.country);
    } else if (action === 'flag') {
      this.flags.hidden = true;
      this.write(changeMember(this.crew, member.id, { country: value }));
    } else if (action === 'close') {
      this.flags.hidden = true;
    } else if (action === 'go') {
      this.ctx.bus.send('crewReady', { crew: this.crew.map((m) => ({ ...m })) });
    }
  }

  private openFlags(current: string): void {
    this.flags.innerHTML = `<div class="flag-head">${icon('arrival')}<span>Select nationality</span>
      <button class="btn nav" data-do="close" data-key="flag-close">${icon('close')}<span>Close</span></button></div>
      <div class="flag-grid">${COUNTRIES.map(([code, name]) =>
        `<button class="flag nav${code === current ? ' on' : ''}" data-do="flag" data-value="${code}" data-key="flag-${code}"${code === current ? ' data-primary' : ''}>
          <img src="${flagUrl(code)}" alt="" loading="lazy"><span>${escapeHtml(name)}</span></button>`).join('')}</div>`;
    this.flags.hidden = false;
  }

  private render(): void {
    this.shown = JSON.stringify(this.crew);
    const member = this.member();
    if (!member) return;
    this.selected = member.id;
    const captain = member === this.crew[0];
    const full = this.crew.length >= MAX_CREW;
    const removable = (m: CrewMember) => removeMember(this.crew, m.id) !== this.crew;
    setHtml(this.title, `<span>Crew</span><i>${this.crew.length}/${MAX_CREW}</i>`);

    this.list.innerHTML = this.crew.map((m, i) => `<div class="member${m === member ? ' on' : ''}">
      <button class="member-main nav" data-do="select" data-value="${m.id}" data-key="member-${m.id}">
        ${personIcon(m.type)}<span class="who">${escapeHtml(m.name)}</span><span class="group">${i === 0 ? 'CDR · ' : ''}${code(m.type)}</span><img src="${flagUrl(m.country)}" alt="${escapeHtml(countryName(m.country))}">
      </button>
      <button class="member-remove nav" data-do="remove" data-value="${m.id}" data-key="remove-${m.id}" aria-label="Remove ${escapeHtml(m.name)}"${removable(m) ? '' : ' disabled'}>${icon('close')}</button>
    </div>`).join('') + `<button class="member-add nav" data-do="add" data-key="add"${full ? ' disabled' : ''}>${icon('plus')}<span>Add crew member</span></button>`;

    const { age, sex } = splitType(member.type);
    const choices = (action: string, list: readonly (readonly [string, string])[], current: string | null, off: (value: string) => boolean) =>
      `<div class="choices">${list.map(([value, label]) =>
        `<button class="choice nav${value === current ? ' on' : ''}" data-do="${action}" data-value="${value}" data-key="${action}-${value}" aria-pressed="${value === current}"${off(value) ? ' disabled' : ''}>${label}</button>`).join('')}</div>`;
    this.editor.innerHTML = `
      <div class="field"><label for="crew-name">Name</label><div class="name-row">
        <input id="crew-name" class="name" value="${escapeHtml(member.name)}" maxlength="14" autocomplete="off">
        <button class="choice nav" data-do="dice" data-key="dice" aria-label="Random name" title="Random name">${icon('dice')}</button></div></div>
      <div class="field"><label>Age</label>${choices('age', AGES, age, (value) => captain && value === 'baby')}</div>
      <div class="field"><label>Sex</label>${choices('sex', SEXES, sex, () => age === 'baby')}</div>
      <div class="field"><label>Nationality</label><button class="choice flag-btn nav" data-do="flags" data-key="flags"><img src="${flagUrl(member.country)}" alt=""><span>${escapeHtml(countryName(member.country))}</span></button></div>`;

    this.actions.innerHTML = `<button class="btn big primary nav" data-do="go" data-key="go" data-primary>${icon('check')}<span>Confirm crew</span></button>`;
  }
}
