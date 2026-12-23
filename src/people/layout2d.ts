import type { PersonType } from '../core/types';

export interface StageSpot {
  x: number;
  /** Height of the riser. */
  y: number;
  /** Negative values are nearer to the camera. */
  z: number;
}

const TALL: Record<PersonType, number> = { 'adult-male': 1.78, 'adult-female': 1.66, 'teen-male': 1.62, 'teen-female': 1.55, 'kid-male': 1.2, 'kid-female': 1.18, baby: 0.6 };

/** The height step between the rows. */
export const RISER = 0.55;

/**
 * Places the crew on the selection stage. The result has the order of `types`.
 * The first member is the captain and stands at the center of the front row. Babies are on the floor in front.
 */
export function stageLayout(types: PersonType[]): StageSpot[] {
  const spots: StageSpot[] = types.map(() => ({ x: 0, y: 0, z: 0 }));
  const babies = types.map((_, i) => i).filter((i) => types[i] === 'baby');
  const others = types.map((_, i) => i).filter((i) => types[i] !== 'baby');
  const rowCount = others.length <= 6 ? 1 : others.length <= 13 ? 2 : 3;
  const perRow = Math.ceil(others.length / rowCount);
  const captain = others[0];
  const rest = others.slice(1).sort((a, b) => TALL[types[a]!] - TALL[types[b]!] || a - b);
  const ordered = captain === undefined ? rest : [captain, ...rest];
  for (let row = 0; row < rowCount; row++) {
    const members = ordered.slice(row * perRow, (row + 1) * perRow);
    const spacing = 0.74;
    const slots = members.map((_, n) => n - (members.length - 1) / 2);
    slots.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    members.forEach((index, n) => {
      spots[index] = { x: slots[n]! * spacing + (row % 2 ? spacing / 2 : 0), y: row * RISER, z: row * 0.75 };
    });
  }
  babies.forEach((index, n) => {
    const perLine = Math.min(babies.length, 7);
    const line = Math.floor(n / perLine);
    const inLine = Math.min(perLine, babies.length - line * perLine);
    spots[index] = { x: ((n % perLine) - (inLine - 1) / 2) * 0.66 + (others.length % 2 ? 0.34 : 0), y: 0, z: -0.85 - line * 0.6 };
  });
  return spots;
}
