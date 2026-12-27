import type { PersonType } from './types';

export const HAIR_STYLES = ['short', 'curly', 'long', 'ponytail', 'bald'] as const;
export const HAIR_COLORS = ['black', 'brown', 'blond', 'red'] as const;
export const FACIAL_HAIR = ['none', 'stubble', 'moustache', 'beard'] as const;
export const SKIN_TONES = ['light', 'tan', 'brown', 'dark'] as const;
export const EYE_COLORS = ['brown', 'blue', 'green', 'gray'] as const;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type HairColor = (typeof HAIR_COLORS)[number];
export type FacialHair = (typeof FACIAL_HAIR)[number];
export type SkinTone = (typeof SKIN_TONES)[number];
export type EyeColor = (typeof EYE_COLORS)[number];

/** The features that the player selects for a person. A feature that the person type cannot show stays in the data. */
export interface Appearance {
  /** A baby has thin hair with each style except `bald`. */
  hairStyle: HairStyle;
  hairColor: HairColor;
  /** Only the types of `canHaveFacialHair` show it. */
  facialHair: FacialHair;
  skin: SkinTone;
  eyes: EyeColor;
}

/** sRGB hex values. */
export const HAIR_HEX: Record<HairColor, number> = { black: 0x17110d, brown: 0x583822, blond: 0xc99a55, red: 0xa4461f };
export const SKIN_HEX: Record<SkinTone, number> = { light: 0xf4c8ab, tan: 0xd7a17a, brown: 0xa06a45, dark: 0x67432f };
export const EYE_HEX: Record<EyeColor, number> = { brown: 0x5c3820, blue: 0x567a94, green: 0x69734e, gray: 0x7b858c };

export const canHaveFacialHair = (type: PersonType) => type === 'adult-male' || type === 'teen-male';
