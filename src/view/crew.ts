import { canHaveFacialHair, EYE_COLORS, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, type Appearance } from '../core/appearance';
import type { CrewMember, PersonType } from '../core/types';
import { DEFAULT_COUNTRY } from './countries';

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
  'kid-male': ['Alex', 'Nico', 'Tom', 'Eli', 'Bruno', 'Kai', 'Dani', 'Diego'],
  baby: ['Pip', 'Bo', 'Lulu', 'Coco', 'Mimi', 'Tito'],
};

export function canBeCaptain(type: PersonType): boolean {
  return type !== 'baby';
}

/** Returns a name for the type that no person of `people` has. */
export function defaultName(type: PersonType, people: readonly CrewMember[]): string {
  const used = new Set(people.map((m) => m.name));
  const names = NAMES[type];
  for (let round = 1; ; round++) {
    for (const name of names) {
      const candidate = round === 1 ? name : `${name} ${round}`;
      if (!used.has(candidate)) return candidate;
    }
  }
}

/** A different combination of features for each number. */
function defaultAppearance(n: number): Appearance {
  const pick = <T>(list: readonly T[], step: number) => list[Math.floor(n * step) % list.length]!;
  return { hairStyle: pick(HAIR_STYLES.filter((style) => style !== 'bald'), 1), hairColor: pick(HAIR_COLORS, 1.37), facialHair: 'none', skin: pick(SKIN_TONES, 0.73), eyes: pick(EYE_COLORS, 0.41) };
}

/** Makes a person with an id and a name that no person of `people` has. */
export function createMember(type: PersonType, country: string, people: readonly CrewMember[]): CrewMember {
  let n = people.length + 1;
  while (people.some((m) => m.id === `crew-${n}`)) n++;
  return { id: `crew-${n}`, type, name: defaultName(type, people), country, appearance: defaultAppearance(n) };
}

/** A game without saved people starts with this captain alone. */
export function defaultCaptain(country = DEFAULT_COUNTRY): CrewMember {
  return { id: 'crew-1', type: 'kid-male', name: defaultName('kid-male', []), country, appearance: { hairStyle: 'short', hairColor: 'brown', facialHair: 'none', skin: 'light', eyes: 'brown' } };
}

/** The facial hair that a person shows. */
export const shownFacialHair = ({ type, appearance }: CrewMember) => (canHaveFacialHair(type) ? appearance.facialHair : FACIAL_HAIR[0]);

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
