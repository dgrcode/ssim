import { canHaveFacialHair, EYE_HEX, HAIR_HEX, SKIN_HEX, type FacialHair, type HairStyle } from '../core/appearance';
import type { CrewMember } from '../core/types';

/** The appearance of one person. Colors are sRGB hex values. */
export interface Look {
  skin: number;
  hair: number;
  iris: number;
  accent: number;
  /** `tuft` is the thin hair of a baby. */
  style: HairStyle | 'tuft';
  facialHair: FacialHair;
}

const ACCENTS = [0x2f7de1, 0xe2562b, 0x2fa56a, 0x9457d8, 0xe0a019, 0x18a6b8, 0xd8477f];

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

/** The appearance gives the face and the hair. The id gives the suit color, so that it is always the same for one person. */
export function lookOf({ id, type, appearance }: CrewMember): Look {
  const random = seeded(hashString(id));
  return {
    skin: SKIN_HEX[appearance.skin],
    hair: HAIR_HEX[appearance.hairColor],
    iris: EYE_HEX[appearance.eyes],
    accent: ACCENTS[Math.floor(random() * ACCENTS.length)]!,
    style: type === 'baby' && appearance.hairStyle !== 'bald' ? 'tuft' : appearance.hairStyle,
    facialHair: canHaveFacialHair(type) ? appearance.facialHair : 'none',
  };
}
