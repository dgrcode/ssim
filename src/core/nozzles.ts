/** One engine nozzle, in m, in the local axes of its stage. */
export interface Nozzle {
  x: number;
  z: number;
  radius: number;
}

/** The engines of the booster, from the center to the outside. */
export const BOOSTER_NOZZLES: readonly Nozzle[] = ([[3, 0.82, 0], [10, 2.3, 0.3], [20, 3.85, 0]] as const).flatMap(([count, ring, phase]) =>
  Array.from({ length: count }, (_, i) => {
    const a = phase + (i * 2 * Math.PI) / count;
    return { x: Math.sin(a) * ring, z: Math.cos(a) * ring, radius: 0.56 };
  }),
);

/** The engines of the ship: three small ones, and three large ones for the vacuum. */
export const SHIP_NOZZLES: readonly Nozzle[] = [0, 1, 2].flatMap((i) => {
  const inner = (i * 2 * Math.PI) / 3;
  const outer = inner + Math.PI / 3;
  return [
    { x: Math.sin(inner) * 1.05, z: Math.cos(inner) * 1.05, radius: 0.65 },
    { x: Math.sin(outer) * 2.95, z: Math.cos(outer) * 2.95, radius: 1.15 },
  ];
});
