import type { PersonType } from '../core/types';

/** The hair shapes of a person. */
export type HairStyle = 'short' | 'swoop' | 'bob' | 'long' | 'ponytail' | 'bun' | 'curls' | 'tuft';

/** The appearance of one person. Colors are sRGB hex values. */
export interface Look {
  skin: number;
  hair: number;
  iris: number;
  accent: number;
  style: HairStyle;
}

const SKINS = [0xf7d3bc, 0xf4c8ab, 0xf0bd9c, 0xe9b08c];
const HAIRS = [0x17110d, 0x33211a, 0x583822, 0x8a5a30, 0xc99a55, 0xa4461f, 0x241a16];
const IRISES = [0x5c3820, 0x40271a, 0x44789c, 0x568049, 0x7a5430];
const ACCENTS = [0x2f7de1, 0xe2562b, 0x2fa56a, 0x9457d8, 0xe0a019, 0x18a6b8, 0xd8477f];
const MALE: HairStyle[] = ['short', 'swoop', 'short', 'curls', 'swoop'];
const FEMALE: HairStyle[] = ['long', 'bob', 'ponytail', 'bun', 'curls'];
const BABY: HairStyle[] = ['tuft', 'tuft', 'curls', 'swoop'];

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Returns a repeatable pseudo-random generator with values from 0 to 1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same id and type always give the same look. */
export function lookOf(id: string, type: PersonType): Look {
  const random = seeded(hashString(`${id}/${type}`));
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!;
  const skin = pick(SKINS);
  const hair = pick(HAIRS);
  const iris = pick(IRISES);
  const accent = pick(ACCENTS);
  const style = pick(type === 'baby' ? BABY : type.endsWith('female') ? FEMALE : MALE);
  return { skin, hair, iris, accent, style };
}
