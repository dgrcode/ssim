import type { Footstep, StepSurface } from '../core/types';

export const STEP_SURFACES = ['grass', 'regolith', 'metal'] as const satisfies readonly StepSurface[];
export const STEP_VARIANTS = 8;

/** The encoded recordings of each surface. A recording that does not load is absent. */
export type StepFiles = Record<StepSurface, ArrayBuffer[]>;

/** Loads the recorded footsteps. See `scripts/footstep-sounds.mjs` for their source. */
export async function fetchSteps(): Promise<StepFiles> {
  const load = async (surface: StepSurface) => {
    const files = await Promise.allSettled(Array.from({ length: STEP_VARIANTS }, async (_, i) => {
      const response = await fetch(`${import.meta.env.BASE_URL}sounds/step-${surface}-${i}.wav`);
      if (!response.ok) throw new Error(response.statusText);
      return response.arrayBuffer();
    }));
    return files.flatMap((file) => (file.status === 'fulfilled' ? [file.value] : []));
  };
  const [grass, regolith, metal] = await Promise.all(STEP_SURFACES.map(load));
  return { grass: grass!, regolith: regolith!, metal: metal! };
}

/** The level and the playback speed of a footstep. Both are 1 for an adult at the camera. */
export function stepTone({ distance, height }: Footstep): { level: number; speed: number } {
  const size = Math.min(1, height / 1.78);
  return { level: (0.55 + 0.45 * size) / (1 + distance / 14), speed: 1 + (1 - size) * 0.35 };
}
