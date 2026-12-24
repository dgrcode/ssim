import { canHaveFacialHair, EYE_HEX, HAIR_HEX, SKIN_HEX, type Appearance } from '../core/appearance';
import type { CrewMember, GameContext, PersonType } from '../core/types';
import { COUNTRIES } from './countries';
import { canBeCaptain, defaultName, joinType, PERSON_TYPES, splitType, type AgeGroup, type Sex } from './crew';
import { el, escapeHtml, flagUrl } from './dom';
import { emblem, icon, portrait } from './icons';
import {
  addCrew, assign, captainOf, changeAstronaut, crewsWith, defaultRoster, deleteAstronaut, deleteCrew, loadRoster, makeCaptain, MAX_CREW, MAX_CREW_NAME, MAX_NAME, peopleOf,
  recruit, renameCrew, saveRoster, unassign, type Roster, type SavedCrew,
} from './roster';

type Choice = readonly [value: string, label: string];

const code = (type: PersonType) => PERSON_TYPES.find((t) => t[0] === type)![2];
const countryName = (code: string) => COUNTRIES.find((c) => c[0] === code)?.[1] ?? code;
const flag = (country: string) => `<img src="${flagUrl(country)}" alt="${escapeHtml(countryName(country))}" loading="lazy">`;
const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;

const AGES: readonly Choice[] = [['adult', 'Adult'], ['teen', 'Teen'], ['kid', 'Child'], ['baby', 'Infant']];
const SEXES: readonly Choice[] = [['female', 'Female'], ['male', 'Male']];
const STYLES: readonly Choice[] = [['bald', 'Bald'], ['short', 'Short'], ['curly', 'Curly'], ['long', 'Long'], ['ponytail', 'Ponytail']];
const BABY_STYLES: readonly Choice[] = [['bald', 'Bald'], ['short', 'Thin hair']];
const FACIAL: readonly Choice[] = [['none', 'None'], ['stubble', 'Stubble'], ['moustache', 'Moustache'], ['beard', 'Beard']];
const COLORS: readonly Choice[] = [['black', 'Black'], ['brown', 'Brown'], ['blond', 'Blond'], ['red', 'Red']];
const SKINS: readonly Choice[] = [['light', 'Light'], ['tan', 'Tan'], ['brown', 'Brown'], ['dark', 'Dark']];
const EYES: readonly Choice[] = [['brown', 'Brown'], ['blue', 'Blue'], ['green', 'Green'], ['gray', 'Gray']];

const MAX_PITCH = 1.1;
const MIN_PITCH = -0.35;

export interface Turn {
  /** The pointer movement in pixels. */
  x: number;
  y: number;
  /** The wheel movement in pixels. */
  zoom: number;
  /** From -1 to 1. */
  stickX: number;
  stickY: number;
}

/**
 * The first screen of a game. The left panel has all astronauts, or the fields of one astronaut. The right panel has all crews, or the people of one crew.
 * The start of a mission is possible only from an open crew, and after a question.
 * It saves the roster at each change, writes `ctx.state.crewStage`, and sends `crewReady` at the end.
 */
export class CrewScreen {
  readonly root: HTMLElement;
  private left: HTMLElement;
  private right: HTMLElement;
  private panel: HTMLElement;
  private open: 'flags' | 'board' | null = null;
  private roster: Roster;
  private saved = true;
  /** The id of the astronaut in the left panel, or `null` for the list. */
  private editing: string | null = null;
  /** The astronaut on the stage while no crew is open. */
  private shown: string | null = null;
  /** The id of the crew in the right panel, or `null` for the list. */
  private crewId: string | null = null;
  private tab: 'profile' | 'appearance' = 'profile';
  /** The delete button for which the next press is final. */
  private confirm = '';
  /** The people whose name the game selected. Their name follows their type. */
  private autoNamed = new Set<string>();
  private drawn = false;

  constructor(private ctx: GameContext, parent: HTMLElement) {
    this.root = el('div', 'crew-screen', parent);
    this.left = el('div', 'crew-side people panel', this.root);
    this.right = el('div', 'crew-side crews panel', this.root);
    this.panel = el('div', 'crew-panel panel', this.root);
    this.root.dataset.side = 'people';
    const loaded = loadRoster();
    this.roster = loaded ?? defaultRoster();
    if (!loaded) this.autoNamed.add(this.roster.astronauts[0]!.id);
    this.root.addEventListener('click', (e) => this.click(e));
    this.root.addEventListener('input', (e) => this.type(e.target as HTMLInputElement));
    this.root.addEventListener('focusout', (e) => this.leaveField(e.target as HTMLInputElement));
  }

  /** The open list or question, or `null`. */
  get overlay(): HTMLElement | null {
    return this.open ? this.panel : null;
  }

  /** Goes back one step. Returns false when there is no step back. */
  back(): boolean {
    if (this.open) this.open = null;
    else if (this.confirm) this.confirm = '';
    else if (this.editing) this.edit(null);
    else if (this.crewId) this.openCrew(null);
    else return false;
    this.render();
    return true;
  }

  /** Turns the camera around the people. */
  turn({ x, y, zoom, stickX, stickY }: Turn, dt: number): void {
    const { orbit } = this.ctx.state.crewStage;
    orbit.yaw += x * 0.008 + stickX * dt * 2.4;
    orbit.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, orbit.pitch + y * 0.006 - stickY * dt * 1.6));
    orbit.zoom = Math.min(2, Math.max(0.55, orbit.zoom * Math.exp(zoom * 0.0012)));
  }

  /** Call each frame while the screen is visible. */
  update(): void {
    if (!this.drawn) {
      this.drawn = true;
      this.render();
    }
    this.updateStage();
  }

  private get crew(): SavedCrew | undefined {
    return this.roster.crews.find((c) => c.id === this.crewId);
  }

  private get person(): CrewMember | undefined {
    return this.roster.astronauts.find((a) => a.id === this.editing);
  }

  private get shownPerson(): CrewMember | undefined {
    return this.roster.astronauts.find((a) => a.id === this.shown) ?? this.roster.astronauts[0];
  }

  private updateStage(): void {
    const stage = this.ctx.state.crewStage;
    const { crew, person } = this;
    const people = crew ? peopleOf(this.roster, crew) : [this.shownPerson ?? []].flat();
    stage.people = person && !people.includes(person) ? [person, ...people.slice(1)] : people;
    stage.captain = crew ? (captainOf(people)?.id ?? null) : null;
    stage.focus = person?.id ?? null;
    stage.closeUp = this.tab === 'appearance';
    let [x, y, right, bottom] = [0, 0, innerWidth, innerHeight];
    for (const side of [this.left, this.right]) {
      const box = side.getBoundingClientRect();
      if (!box.width) continue;
      if (box.width > innerWidth * 0.7) bottom = box.top;
      else if (box.left < innerWidth / 2 && box.right < innerWidth * 0.7) x = box.right;
      else right = box.left;
    }
    stage.free = { x: x / innerWidth, y: y / innerHeight, width: Math.max(0.1, (right - x) / innerWidth), height: Math.max(0.1, (bottom - y) / innerHeight) };
  }

  private resetCamera(): void {
    Object.assign(this.ctx.state.crewStage.orbit, { yaw: 0, pitch: 0, zoom: 1 });
  }

  private edit(id: string | null): void {
    this.editing = id;
    if (id) this.shown = id;
    this.root.dataset.side = 'people';
    if (!id) this.tab = 'profile';
    this.resetCamera();
  }

  private openCrew(id: string | null): void {
    this.crewId = id;
    this.editing = null;
    this.root.dataset.side = 'crews';
    this.resetCamera();
  }

  private store(roster: Roster): void {
    this.roster = roster;
    this.saved = saveRoster(roster);
  }

  /** Changes a name and keeps all buttons in place, so that a click after typing is not lost. */
  private type(input: HTMLInputElement): void {
    if (input.dataset.field === 'crew' && this.crewId) this.store(renameCrew(this.roster, this.crewId, input.value.slice(0, MAX_CREW_NAME)));
    else if (this.editing) {
      this.autoNamed.delete(this.editing);
      this.store(changeAstronaut(this.roster, this.editing, { name: input.value.slice(0, MAX_NAME) }));
      for (const name of this.right.querySelectorAll(`[data-name="${this.editing}"]`)) name.textContent = this.person!.name;
    }
  }

  private leaveField(input: HTMLInputElement): void {
    if (input.tagName !== 'INPUT' || input.value.trim()) return;
    const { person } = this;
    if (input.dataset.field === 'crew') {
      input.value = 'Crew';
      this.type(input);
    } else if (person) {
      input.value = defaultName(person.type, this.others(person));
      this.type(input);
      this.autoNamed.add(person.id);
    }
  }

  private others(person: CrewMember): CrewMember[] {
    return this.roster.astronauts.filter((a) => a !== person);
  }

  private click(e: Event): void {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (!button) return;
    const { do: action = '', value = '' } = button.dataset;
    const sure = this.confirm === action;
    this.confirm = '';
    if (action.startsWith('delete-') && !sure) this.confirm = action;
    else this.act(action, value);
    this.render();
  }

  private act(action: string, value: string): void {
    const { crew, person } = this;
    switch (action) {
      case 'side': this.root.dataset.side = value; return;
      case 'close': this.open = null; return;
      case 'edit': this.edit(value); return;
      case 'list': this.edit(null); return;
      case 'recruit': {
        this.store(recruit(this.roster, this.roster.astronauts.at(-1)?.country ?? 'es'));
        const { id } = this.roster.astronauts.at(-1)!;
        this.autoNamed.add(id);
        this.edit(id);
        return;
      }
      case 'open-crew': this.openCrew(value); return;
      case 'crews': this.openCrew(null); return;
      case 'new-crew':
        this.store(addCrew(this.roster));
        this.openCrew(this.roster.crews.at(-1)!.id);
        return;
    }
    if (crew) this.changeCrew(crew, action, value);
    if (person) this.changePerson(person, action, value);
  }

  private changeCrew(crew: SavedCrew, action: string, value: string): void {
    switch (action) {
      case 'assign': return this.store(crew.members.includes(value) ? unassign(this.roster, crew.id, value) : assign(this.roster, crew.id, value));
      case 'remove': return this.store(unassign(this.roster, crew.id, value));
      case 'captain': return this.store(makeCaptain(this.roster, crew.id, value));
      case 'copy-crew':
        this.store(addCrew(this.roster, crew.members));
        return this.openCrew(this.roster.crews.at(-1)!.id);
      case 'delete-crew':
        this.store(deleteCrew(this.roster, crew.id));
        return this.openCrew(null);
      case 'board':
        this.open = 'board';
        return;
      case 'go': {
        const people = peopleOf(this.roster, crew);
        if (!captainOf(people)) return;
        this.ctx.bus.send('crewReady', { crew: people.map((m) => ({ ...m, appearance: { ...m.appearance } })) });
      }
    }
  }

  private changePerson(person: CrewMember, action: string, value: string): void {
    const now = splitType(person.type);
    const change = (part: Partial<Omit<CrewMember, 'id'>>) => this.store(changeAstronaut(this.roster, person.id, part));
    const setType = (type: PersonType) => change({ type, name: this.autoNamed.has(person.id) && type !== person.type ? defaultName(type, this.others(person)) : person.name });
    switch (action) {
      case 'tab':
        this.tab = value as typeof this.tab;
        return;
      case 'age': return setType(joinType(value as AgeGroup, now.sex ?? 'female'));
      case 'sex': return setType(joinType(now.age, value as Sex));
      case 'dice':
        this.autoNamed.add(person.id);
        return change({ name: defaultName(person.type, this.roster.astronauts) });
      case 'flags':
        this.open = 'flags';
        return;
      case 'flag':
        this.open = null;
        return change({ country: value });
      case 'delete-astronaut':
        this.store(deleteAstronaut(this.roster, person.id));
        return this.edit(null);
      case 'hairStyle': case 'hairColor': case 'facialHair': case 'skin': case 'eyes':
        return change({ appearance: { ...person.appearance, [action]: value } as Appearance });
    }
  }

  private render(): void {
    const { crew, person } = this;
    const draw = (box: HTMLElement, html: string) => {
      const scroll = box.querySelector('.side-body')?.scrollTop ?? 0;
      const view = box.dataset.view;
      box.innerHTML = html;
      box.dataset.view = box.firstElementChild?.id ?? '';
      const body = box.querySelector('.side-body');
      if (body && view === box.dataset.view) body.scrollTop = scroll;
    };
    const { side } = this.root.dataset;
    const sides = `<div class="side-switch">${[['people', 'Astronauts'], ['crews', crew ? escapeHtml(crew.name) : 'Crews']].map(([value, label]) =>
      `<button class="tab nav${value === side ? ' on' : ''}" data-do="side" data-value="${value}" data-key="side-${value}">${label}</button>`).join('')}</div>`;
    draw(this.left, person ? this.editorHtml(person) : this.peopleHtml(crew, sides));
    draw(this.right, crew ? this.crewHtml(crew, sides) : this.crewsHtml(sides));
    this.panel.hidden = !this.open;
    this.panel.classList.toggle('question', this.open === 'board');
    this.panel.innerHTML = this.open === 'flags' ? this.flagsHtml(person?.country ?? '') : this.open === 'board' && crew ? this.boardHtml(crew) : '';
  }

  private deleteHtml(kind: 'astronaut' | 'crew', question: string): string {
    const action = `delete-${kind}`;
    const sure = this.confirm === action;
    return `<button class="side-act nav${sure ? ' sure' : ''}" data-do="${action}" data-key="${action}">${icon('trash')}<span>${sure ? question : 'Delete'}</span></button>`;
  }

  private peopleHtml(crew: SavedCrew | undefined, sides: string): string {
    const { astronauts } = this.roster;
    const full = !!crew && crew.members.length >= MAX_CREW;
    return `<div class="side-head" id="people">${sides}<h2>Astronauts</h2><i>${astronauts.length}</i></div>
      ${crew ? `<p class="side-note">Press + to add an astronaut to <b>${escapeHtml(crew.name)}</b>.</p>` : this.saved ? '' : '<p class="side-note">Not saved. The browser does not permit storage.</p>'}
      <div class="side-body">${astronauts.map((a) => {
        const on = !!crew?.members.includes(a.id);
        return `<div class="member${on ? ' in' : ''}${!crew && a === this.shownPerson ? ' shown' : ''}">
          <button class="member-main nav" data-do="edit" data-value="${a.id}" data-key="edit-${a.id}">${portrait(a)}<span class="who">${escapeHtml(a.name)}</span><span class="group">${code(a.type)}</span>${flag(a.country)}</button>
          ${crew ? `<button class="member-act nav${on ? ' on' : ''}" data-do="assign" data-value="${a.id}" data-key="assign-${a.id}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${escapeHtml(a.name)}"${full && !on ? ' disabled' : ''}>${icon(on ? 'check' : 'plus')}</button>` : ''}</div>`;
      }).join('') || '<p class="side-note">There are no astronauts.</p>'}</div>
      <div class="side-foot"><button class="side-new nav" data-do="recruit" data-key="recruit">${icon('plus')}<span>New astronaut</span></button></div>`;
  }

  private crewsHtml(sides: string): string {
    const { crews } = this.roster;
    return `<div class="side-head" id="crews">${sides}<h2>Crews</h2><i>${crews.length}</i></div>
      <div class="side-body">${crews.map((c) => {
        const people = peopleOf(this.roster, c);
        return `<button class="crew-card nav" data-do="open-crew" data-value="${c.id}" data-key="crew-${c.id}"><b>${escapeHtml(c.name)}</b><i>${people.length}</i>
          <span class="faces">${people.length ? people.slice(0, 7).map((a) => portrait(a)).join('') : '<small>No astronauts</small>'}${people.length > 7 ? `<small>+${people.length - 7}</small>` : ''}</span></button>`;
      }).join('') || '<p class="side-note">There are no crews.</p>'}</div>
      <div class="side-foot"><button class="side-new nav" data-do="new-crew" data-key="new-crew">${icon('plus')}<span>New crew</span></button></div>`;
  }

  private crewHtml(crew: SavedCrew, sides: string): string {
    const people = peopleOf(this.roster, crew);
    const captain = captainOf(people);
    const note = !people.length ? 'This crew has no astronauts. Add them from the list of astronauts.' : captain ? '' : 'An infant cannot be the captain. Add another astronaut.';
    return `<div class="side-head" id="crew-${crew.id}">${sides}<button class="side-back nav" data-do="crews" data-key="crews">${icon('back')}<span>Crews</span></button><i>${people.length}/${MAX_CREW}</i></div>
      <div class="field"><label for="crew-title">Crew name</label><input id="crew-title" class="name" data-field="crew" value="${escapeHtml(crew.name)}" maxlength="${MAX_CREW_NAME}" autocomplete="off"></div>
      ${note ? `<p class="side-note">${note}</p>` : ''}
      <div class="side-body">${people.map((m) => {
        const leads = m === captain;
        const name = escapeHtml(m.name);
        const mark = canBeCaptain(m.type)
          ? `<button class="member-emblem nav${leads ? ' on' : ''}" data-do="captain" data-value="${m.id}" data-key="captain-${m.id}" aria-pressed="${leads}" aria-label="${leads ? `${name} is the captain` : `Make ${name} the captain`}" title="${leads ? 'Captain' : 'Make captain'}">${emblem()}</button>`
          : '<span class="member-emblem"></span>';
        return `<div class="member">${mark}
          <button class="member-main nav" data-do="edit" data-value="${m.id}" data-key="member-${m.id}">${portrait(m)}<span class="who"><span data-name="${m.id}">${name}</span>${leads ? '<small>Captain</small>' : ''}</span>${flag(m.country)}</button>
          <button class="member-act nav" data-do="remove" data-value="${m.id}" data-key="remove-${m.id}" aria-label="Remove ${name} from the crew" title="Remove from the crew">${icon('close')}</button></div>`;
      }).join('')}
        <button class="side-new narrow nav" data-do="side" data-value="people" data-key="add">${icon('plus')}<span>Add astronauts</span></button></div>
      <div class="side-foot"><div class="side-acts"><button class="side-act nav" data-do="copy-crew" data-key="copy-crew">${icon('copy')}<span>Copy</span></button>${this.deleteHtml('crew', 'Delete this crew?')}</div>
        <button class="btn big nav" data-do="board" data-key="board"${captain ? '' : ' disabled'}>${icon('rocket')}<span>Start mission</span></button></div>`;
  }

  private editorHtml(person: CrewMember): string {
    const { age, sex } = splitType(person.type);
    const { appearance } = person;
    const choices = (action: string, list: readonly Choice[], current: string | null, off = false, color?: Record<string, number>) =>
      `<div class="choices">${list.map(([value, label]) =>
        `<button class="choice nav${value === current ? ' on' : ''}" data-do="${action}" data-value="${value}" data-key="${action}-${value}" aria-pressed="${value === current}"${color ? ` aria-label="${label}" title="${label}"` : ''}${off ? ' disabled' : ''}>${color ? `<i class="swatch" style="background:${css(color[value]!)}"></i>` : label}</button>`).join('')}</div>`;
    const tab = (value: string, label: string) => `<button class="tab nav${this.tab === value ? ' on' : ''}" data-do="tab" data-value="${value}" data-key="tab-${value}" aria-pressed="${this.tab === value}">${label}</button>`;
    const baby = age === 'baby';
    const beardless = !canHaveFacialHair(person.type);
    const used = crewsWith(this.roster, person.id).length;
    const fields = this.tab === 'appearance' ? `
        <div class="field colors"><label>Skin</label>${choices('skin', SKINS, appearance.skin, false, SKIN_HEX)}</div>
        <div class="field colors"><label>Eyes</label>${choices('eyes', EYES, appearance.eyes, false, EYE_HEX)}</div>
        <div class="field colors"><label>Hair color</label>${choices('hairColor', COLORS, appearance.hairColor, false, HAIR_HEX)}</div>
        <div class="field wide"><label>Hairstyle</label>${baby ? choices('hairStyle', BABY_STYLES, appearance.hairStyle === 'bald' ? 'bald' : 'short') : choices('hairStyle', STYLES, appearance.hairStyle)}</div>
        <div class="field wide"><label>Facial hair</label>${choices('facialHair', FACIAL, beardless ? null : appearance.facialHair, beardless)}</div>` : `
        <div class="field"><label for="person-name">Name</label><div class="name-row">
          <input id="person-name" class="name" value="${escapeHtml(person.name)}" maxlength="${MAX_NAME}" autocomplete="off">
          <button class="choice nav" data-do="dice" data-key="dice" aria-label="Random name" title="Random name">${icon('dice')}</button></div></div>
        <div class="field"><label>Age</label>${choices('age', AGES, age)}</div>
        <div class="field"><label>Sex</label>${choices('sex', SEXES, sex, baby)}</div>
        <div class="field"><label>Nationality</label><button class="choice flag-btn nav" data-do="flags" data-key="flags">${flag(person.country)}<span>${escapeHtml(countryName(person.country))}</span></button></div>`;
    return `<div class="side-head" id="edit-${person.id}"><button class="side-back nav" data-do="list" data-key="list">${icon('back')}<span>Astronauts</span></button></div>
      <div class="tabs">${tab('profile', 'Profile')}${tab('appearance', 'Appearance')}</div>
      <div class="side-body fields">${fields}</div>
      <div class="side-foot"><div class="side-acts">${this.deleteHtml('astronaut', used ? `Delete, also from ${used} crew${used > 1 ? 's' : ''}?` : 'Delete this astronaut?')}<button class="side-act nav" data-do="list" data-key="done">${icon('check')}<span>Done</span></button></div></div>`;
  }

  private flagsHtml(current: string): string {
    return `<div class="panel-head">${icon('arrival')}<span>Select nationality</span><button class="btn nav" data-do="close" data-key="panel-close">${icon('close')}<span>Close</span></button></div>
      <div class="flag-grid">${COUNTRIES.map(([code, name]) =>
        `<button class="flag nav${code === current ? ' on' : ''}" data-do="flag" data-value="${code}" data-key="flag-${code}"${code === current ? ' data-primary' : ''}>
          <img src="${flagUrl(code)}" alt="" loading="lazy"><span>${escapeHtml(name)}</span></button>`).join('')}</div>`;
  }

  private boardHtml(crew: SavedCrew): string {
    const people = peopleOf(this.roster, crew);
    const captain = captainOf(people);
    return `<h2>Start the mission with ${escapeHtml(crew.name)}?</h2>
      <div class="faces">${people.map((m) => `<span>${portrait(m)}<b>${escapeHtml(m.name)}</b>${m === captain ? emblem() : ''}</span>`).join('')}</div>
      <div class="question-acts"><button class="btn big nav" data-do="close" data-key="panel-close" data-primary>${icon('back')}<span>Go back</span></button>
        <button class="btn big primary nav" data-do="go" data-key="go">${icon('rocket')}<span>Start mission</span></button></div>`;
  }
}
