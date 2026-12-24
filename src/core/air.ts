/** How well the air carries sound and vibration: 0 in a vacuum and 1 at sea level on Earth. `density` is in kg/m³. */
export function airFactor(density: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, density) / 1.225));
}

/** The strength of the wind on the hull, from 0 to 1. `density` is in kg/m³ and `speed` in m/s. */
export function windForce(density: number, speed: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, 0.5 * density * speed * speed) / 25000));
}
