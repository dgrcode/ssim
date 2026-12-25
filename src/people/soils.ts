import type { BodyId } from '../core/types';

/** How loose ground of a body takes marks and throws dust. */
export interface Soil {
  /** The color of one grain of dust, in linear RGB. */
  grain: readonly [number, number, number];
  /** A factor on the number of grains. */
  amount: number;
  /** A factor on the speed at which the dust starts. */
  kick: number;
  /** The longest time in s that a grain exists. */
  life: number;
  /** The rate in 1/s at which the air takes the speed of a grain. 0 in a vacuum. */
  drag: number;
  /** The speed of the air near the ground in m/s. */
  wind: number;
  /** The size of a grain relative to coarse sand. */
  coarse: number;
  /** The fine dust: its color, its largest radius in m, and its opacity. Air holds it as a cloud. In a vacuum it flies in arcs and falls as fast as a stone. */
  cloud: { color: readonly [number, number, number]; size: number; opacity: number };
  /** The depth in m of a footprint in the light. */
  printDepth: number;
  /** The visible part of a mark, from 0 to 1. */
  printStrength: number;
}

/** The loose ground of each body. A body without an entry has no marks, no dust, and no quad. */
export const SOILS: Partial<Record<BodyId, Soil>> = {
  moon: { grain: [0.34, 0.333, 0.32], amount: 1, kick: 1, life: 3, drag: 0, wind: 0, coarse: 0.5, cloud: { color: [0.24, 0.235, 0.226], size: 0.26, opacity: 0.42 }, printDepth: 0.03, printStrength: 1 },
  mercury: { grain: [0.36, 0.3, 0.245], amount: 1, kick: 1, life: 3, drag: 0, wind: 0, coarse: 0.5, cloud: { color: [0.31, 0.258, 0.21], size: 0.26, opacity: 0.42 }, printDepth: 0.03, printStrength: 1 },
  mars: { grain: [0.42, 0.22, 0.12], amount: 0.8, kick: 1, life: 3.5, drag: 5, wind: 0.35, coarse: 1, cloud: { color: [0.62, 0.37, 0.21], size: 0.42, opacity: 0.6 }, printDepth: 0.035, printStrength: 1 },
  venus: { grain: [0.2, 0.17, 0.14], amount: 0.45, kick: 0.8, life: 1.3, drag: 14, wind: 0.05, coarse: 1, cloud: { color: [0.36, 0.27, 0.18], size: 0.22, opacity: 0.5 }, printDepth: 0.018, printStrength: 0.85 },
};
