import type { CrewMember, PersonType } from '../core/types';

export const MAX_CREW = 20;

export const PERSON_TYPES: readonly (readonly [type: PersonType, label: string, code: string])[] = [
  ['adult-female', 'Adult · female', 'ADULT F'],
  ['adult-male', 'Adult · male', 'ADULT M'],
  ['teen-female', 'Teen · female', 'TEEN F'],
  ['teen-male', 'Teen · male', 'TEEN M'],
  ['kid-female', 'Child · female', 'CHILD F'],
  ['kid-male', 'Child · male', 'CHILD M'],
  ['baby', 'Infant', 'INFANT'],
];

const NAMES: Record<PersonType, string[]> = {
  'adult-female': ['Ana', 'Maya', 'Sara', 'Lucia', 'Nina', 'Amara', 'Elena', 'Mei'],
  'adult-male': ['Leo', 'David', 'Omar', 'Marco', 'Kenji', 'Pablo', 'Sam', 'Ivan'],
  'teen-female': ['Zoe', 'Iris', 'Aisha', 'Vera', 'Luna', 'Emma'],
  'teen-male': ['Alex', 'Hugo', 'Ravi', 'Teo', 'Noah', 'Max'],
  'kid-female': ['Mia', 'Lia', 'Ada', 'Nora', 'Alma', 'Yuki'],
  'kid-male': ['Diego', 'Nico', 'Tom', 'Eli', 'Bruno', 'Kai', 'Dani'],
  baby: ['Pip', 'Bo', 'Lulu', 'Coco', 'Mimi', 'Tito'],
};

export function canBeCaptain(type: PersonType): boolean {
  return type !== 'baby';
}

/** Returns a name for the type that no member of `crew` has. */
export function defaultName(type: PersonType, crew: readonly CrewMember[]): string {
  const used = new Set(crew.map((m) => m.name));
  const names = NAMES[type];
  for (let round = 1; ; round++) {
    for (const name of names) {
      const candidate = round === 1 ? name : `${name} ${round}`;
      if (!used.has(candidate)) return candidate;
    }
  }
}

export function createMember(type: PersonType, country: string, crew: readonly CrewMember[]): CrewMember {
  let n = crew.length + 1;
  while (crew.some((m) => m.id === `crew-${n}`)) n++;
  return { id: `crew-${n}`, type, name: defaultName(type, crew), country };
}

/** The crew at the start of a game is this captain alone. */
export function defaultCaptain(): CrewMember {
  return { id: 'crew-1', type: 'kid-male', name: 'Diego', country: 'es' };
}

/** Returns a new crew with one more member, or the same array when the crew is full. */
export function addMember(crew: CrewMember[], type: PersonType, country: string): CrewMember[] {
  if (crew.length >= MAX_CREW || (crew.length === 0 && !canBeCaptain(type))) return crew;
  return [...crew, createMember(type, country, crew)];
}

/** Returns a new crew with the changes to one member. A change that makes the captain a baby has no effect. */
export function changeMember(crew: CrewMember[], id: string, change: Partial<Omit<CrewMember, 'id'>>): CrewMember[] {
  return crew.map((member, i) => {
    if (member.id !== id) return member;
    if (change.type && i === 0 && !canBeCaptain(change.type)) return member;
    const next = { ...member, ...change };
    const others = crew.filter((m) => m.id !== id);
    if (change.type && NAMES[member.type].includes(member.name.replace(/ \d+$/, ''))) next.name = change.name ?? defaultName(change.type, others);
    return next;
  });
}

/** Returns a new crew without the member. If the captain leaves, the next person who is not a baby becomes the captain. Without such a person, the crew does not change. */
export function removeMember(crew: CrewMember[], id: string): CrewMember[] {
  const rest = crew.filter((member) => member.id !== id);
  const captain = rest.find((member) => canBeCaptain(member.type));
  return captain ? [captain, ...rest.filter((member) => member !== captain)] : crew;
}

export type AgeGroup = 'adult' | 'teen' | 'kid' | 'baby';
export type Sex = 'female' | 'male';

/** `sex` is `null` for a baby. */
export function splitType(type: PersonType): { age: AgeGroup; sex: Sex | null } {
  const [age, sex] = type.split('-') as [AgeGroup, Sex | undefined];
  return { age, sex: sex ?? null };
}

export function joinType(age: AgeGroup, sex: Sex): PersonType {
  return age === 'baby' ? 'baby' : `${age}-${sex}`;
}
