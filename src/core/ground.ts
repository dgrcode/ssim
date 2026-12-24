import type { BodyId } from './types';

/** The sound of a step on the ground of a body. */
export const stepSurface = (body: BodyId | null): 'grass' | 'regolith' => (body === null || body === 'earth' ? 'grass' : 'regolith');
