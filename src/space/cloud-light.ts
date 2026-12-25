/** The sunlight below the 1 bar level of the planets without a solid surface. The sources are in "Light in the clouds" in `docs/architecture.md`. */
import type { BodyData } from '../core/types';

export type Rgb = [number, number, number];

/** Molar masses in g/mol. */
const MASS: Record<string, number> = { H2: 2.016, He: 4.003, CH4: 16.04 };
/**
 * The absorption of methane in cm² for each molecule, for red (590-650 nm), green (515-575 nm) and blue (430-490 nm).
 * Each value is the mean of one sixth of the band, from the clearest wavelengths to the darkest.
 */
const METHANE = [
  [1.8e-27, 4.2e-27, 7.6e-27, 1.0e-26, 2.5e-26, 1.6e-25],
  [5.9e-28, 1.2e-27, 1.7e-27, 3.2e-27, 7.6e-27, 3.0e-26],
  [2.6e-29, 1.1e-28, 2.0e-28, 3.8e-28, 1.0e-27, 5.2e-27],
] as const;
/** The Rayleigh scattering of hydrogen in cm² for each molecule, for the same three bands. */
const RAYLEIGH = [5.7e-28, 9.6e-28, 1.93e-27] as const;
/** The clouds end this far in bar below the 1 bar level. */
const CLOUD_LAYER = 4;
/** The optical depth of all clouds for the direct sunlight, and for light that already comes from all directions. */
const CLOUD_DEPTH = 20;
const CLOUD_DIFFUSE_DEPTH = 3;

/** Pressure in bar below the 1 bar level, minus 1. It is 0 above that level. */
const excess = (altitude: number, scaleHeight: number) => Math.exp(Math.max(-altitude / scaleHeight, 0)) - 1;

const clouds = (bars: number) => Math.min(bars / CLOUD_LAYER, 1);

/** The part of the light that goes through a layer that scatters and absorbs, for a uniform layer and light from all directions. */
function throughLayer(absorption: number, scattering: number): number {
  const x = Math.sqrt(3 * absorption * (absorption + scattering));
  return 1 / (Math.cosh(x) + 0.75 * scattering * (x > 1e-6 ? Math.sinh(x) / x : 1));
}

/** The part of the red, green and blue sunlight that reaches an altitude in m, from all directions. It is 1 above the 1 bar level. */
export function cloudLight({ mu, radius, atmosphere }: Pick<BodyData, 'mu' | 'radius' | 'atmosphere'>, altitude: number): Rgb {
  const { composition, scaleHeight } = atmosphere!;
  const bars = excess(altitude, scaleHeight);
  if (bars === 0) return [1, 1, 1];
  const mass = composition.reduce((sum, { gas, fraction }) => sum + (MASS[gas] ?? 0) * fraction, 0);
  const methane = composition.find(({ gas }) => gas === 'CH4')?.fraction ?? 0;
  /** Molecules in a column of 1 cm². */
  const column = (bars * 1e5 * 6.022e23) / (mass * 1e-3 * (mu / radius ** 2)) / 1e4;
  return METHANE.map((bands, c) => {
    const scattering = column * RAYLEIGH[c]! + CLOUD_DIFFUSE_DEPTH * clouds(bars);
    return bands.reduce((sum, k) => sum + throughLayer(column * methane * k, scattering), 0) / bands.length;
  }) as Rgb;
}

/** The part of the sunlight that reaches an altitude in m in a straight line, so that it makes shadows. */
export const directLight = (altitude: number, scaleHeight: number): number => Math.exp(-CLOUD_DEPTH * clouds(excess(altitude, scaleHeight)));

/** How much the eyes get used to the dark, from 0 (not at all) to 1 (all light looks the same). */
const ADAPTATION = 0.65;

/** The same light as it looks to eyes that are used to the dark. The colors keep their proportions. */
export function seenLight(light: Rgb): Rgb {
  const [r, g, b] = light;
  const gain = Math.max(0.3 * r + 0.6 * g + 0.1 * b, 1e-5) ** -ADAPTATION;
  return light.map((v) => v * gain) as Rgb;
}
