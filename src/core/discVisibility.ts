/** The visible fraction of a disc with angular radius `sun` behind a disc with angular radius `body`. */
export function discVisibility(separation: number, body: number, sun: number): number {
  const low = Math.abs(body - sun);
  const t = Math.min(Math.max((separation - low) / (body + sun - low), 0), 1);
  return 1 - (1 - t * t * (3 - 2 * t)) * Math.min((body * body) / (sun * sun), 1);
}
