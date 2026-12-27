import { EYE_COLORS, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, type Appearance } from '../core/appearance';
import type { CrewMember } from '../core/types';
import { COUNTRIES, DEFAULT_COUNTRY } from './countries';
import { canBeCaptain, createMember, defaultCaptain, PERSON_TYPES } from './crew';

export const MAX_CREW = 20;
export const MAX_NAME = 14;
export const MAX_CREW_NAME = 20;

/** A named crew. It refers to the astronauts, so a change to an astronaut is visible in each crew. */
export interface SavedCrew {
  id: string;
  name: string;
  /** Astronaut ids. The first person who is not a baby is the captain. */
  members: string[];
}

/** All saved people and crews. The functions of this module return a new roster, or the same one when a change is not possible. */
export interface Roster {
  version: 1;
  astronauts: CrewMember[];
  crews: SavedCrew[];
}

export function defaultRoster(country?: string): Roster {
  const captain = defaultCaptain(country);
  return { version: 1, astronauts: [captain], crews: [{ id: 'crew-1', name: 'Crew 1', members: [captain.id] }] };
}

/** The people of a crew, with the captain first. Without a possible captain, the order does not change. */
export function peopleOf(roster: Roster, crew: SavedCrew): CrewMember[] {
  const people = crew.members.flatMap((id) => roster.astronauts.find((a) => a.id === id) ?? []);
  const captain = people.find((m) => canBeCaptain(m.type));
  return captain ? [captain, ...people.filter((m) => m !== captain)] : people;
}

/** The person who commands these people of a crew, or `null` when all are babies. */
export const captainOf = (people: readonly CrewMember[]) => people.find((m) => canBeCaptain(m.type)) ?? null;

/** Makes a new astronaut. The new astronaut is the last one in the list. */
export function recruit(roster: Roster, country: string): Roster {
  return { ...roster, astronauts: [...roster.astronauts, createMember('adult-female', country, roster.astronauts)] };
}

export function changeAstronaut(roster: Roster, id: string, change: Partial<Omit<CrewMember, 'id'>>): Roster {
  return { ...roster, astronauts: roster.astronauts.map((a) => (a.id === id ? { ...a, ...change } : a)) };
}

/** Deletes an astronaut from the saved people and from all crews. */
export function deleteAstronaut(roster: Roster, id: string): Roster {
  return {
    ...roster,
    astronauts: roster.astronauts.filter((a) => a.id !== id),
    crews: roster.crews.map((c) => ({ ...c, members: c.members.filter((other) => other !== id) })),
  };
}

export const crewsWith = (roster: Roster, id: string) => roster.crews.filter((c) => c.members.includes(id));

/** Makes a crew with `members`. The new crew is the last one in the list. */
export function addCrew(roster: Roster, members: readonly string[] = []): Roster {
  let n = roster.crews.length + 1;
  while (roster.crews.some((c) => c.id === `crew-${n}` || c.name === `Crew ${n}`)) n++;
  return { ...roster, crews: [...roster.crews, { id: `crew-${n}`, name: `Crew ${n}`, members: [...members] }] };
}

const changeCrew = (roster: Roster, id: string, change: (crew: SavedCrew) => Partial<SavedCrew>): Roster => ({
  ...roster, crews: roster.crews.map((c) => (c.id === id ? { ...c, ...change(c) } : c)),
});

export const renameCrew = (roster: Roster, id: string, name: string): Roster => changeCrew(roster, id, () => ({ name }));

/** Deletes a crew. Its astronauts stay saved. */
export const deleteCrew = (roster: Roster, id: string): Roster => ({ ...roster, crews: roster.crews.filter((c) => c.id !== id) });

/** Adds a saved astronaut to a crew that is not full. */
export const assign = (roster: Roster, crew: string, astronaut: string): Roster =>
  changeCrew(roster, crew, ({ members }) => (members.includes(astronaut) || members.length >= MAX_CREW ? {} : { members: [...members, astronaut] }));

/** Removes an astronaut from a crew. The astronaut stays saved. */
export const unassign = (roster: Roster, crew: string, astronaut: string): Roster =>
  changeCrew(roster, crew, ({ members }) => ({ members: members.filter((id) => id !== astronaut) }));

/** Makes a person of a crew its captain. A baby cannot be the captain. */
export function makeCaptain(roster: Roster, crew: string, astronaut: string): Roster {
  const person = roster.astronauts.find((a) => a.id === astronaut);
  if (!person || !canBeCaptain(person.type)) return roster;
  return changeCrew(roster, crew, ({ members }) => (members.includes(astronaut) ? { members: [astronaut, ...members.filter((id) => id !== astronaut)] } : {}));
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const oneOf = <T>(list: readonly T[], value: unknown): T => (list.includes(value as T) ? (value as T) : list[0]!);
const listOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

function readAppearance(value: unknown): Appearance {
  const data = isRecord(value) ? value : {};
  return {
    hairStyle: oneOf(HAIR_STYLES, data.hairStyle), hairColor: oneOf(HAIR_COLORS, data.hairColor),
    facialHair: oneOf(FACIAL_HAIR, data.facialHair), skin: oneOf(SKIN_TONES, data.skin), eyes: oneOf(EYE_COLORS, data.eyes),
  };
}

const uniqueById = <T extends { id: string }>(list: T[]) => list.filter((item, i) => list.findIndex((other) => other.id === item.id) === i);

/** Reads a roster from its text. Replaces unknown values, and returns `null` when the text is not a roster. Older data has the crews in `missions`, with the people in `crew`. */
export function parseRoster(text: string): Roster | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.astronauts)) return null;
  const astronauts = uniqueById(listOf(data.astronauts).flatMap((a): CrewMember[] => {
    if (typeof a.id !== 'string' || !/^[\w-]+$/.test(a.id)) return [];
    return [{
      id: a.id,
      type: oneOf(PERSON_TYPES.map(([type]) => type), a.type),
      name: typeof a.name === 'string' ? a.name.slice(0, MAX_NAME) : '',
      country: COUNTRIES.some(([code]) => code === a.country) ? (a.country as string) : DEFAULT_COUNTRY,
      appearance: readAppearance(a.appearance),
    }];
  }));
  const crews = uniqueById(listOf(data.crews ?? data.missions).flatMap((c): SavedCrew[] => {
    if (typeof c.id !== 'string' || !/^[\w-]+$/.test(c.id)) return [];
    const members: unknown[] = [c.members, c.crew].find(Array.isArray) ?? [];
    return [{
      id: c.id,
      name: typeof c.name === 'string' ? c.name.slice(0, MAX_CREW_NAME) : '',
      members: astronauts.map((a) => a.id).filter((id) => members.includes(id)).sort((x, y) => members.indexOf(x) - members.indexOf(y)).slice(0, MAX_CREW),
    }];
  }));
  return { version: 1, astronauts, crews };
}

const STORAGE_KEY = 'ssim-roster';

/** Reads the roster that this browser has, or `null`. */
export function loadRoster(): Roster | null {
  try {
    return parseRoster(localStorage.getItem(STORAGE_KEY) ?? '');
  } catch {
    return null;
  }
}

/** Saves the roster in this browser. Returns false when the browser does not permit it. */
export function saveRoster(roster: Roster): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(roster));
    return true;
  } catch {
    return false;
  }
}
