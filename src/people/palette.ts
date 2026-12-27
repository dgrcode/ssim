import { BONE_NAMES, type BoneName } from './pose';

/** The white outer layer of the suit. */
export const SUIT = 0xe9ebee;
/** The cords, the rings, and the small plates of the suit. */
export const SUIT_SHADE = 0xc3c9d2;
/** The blue inner layer: the shoulders, the neck, the gloves, and the ankles. */
export const UNDER = 0x3d66b0;
/** The soles, and the blue parts of the shoes. */
export const UNDER_DARK = 0x2c4c8c;

/** The number of each bone in the skeleton. */
export const BONE_INDEX = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i])) as Record<BoneName, number>;
