import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';

type Rgb = readonly [number, number, number];

/** The optical model of an atmosphere. Lengths in km and coefficients per km, for red, green, and blue light. */
export interface AirModel {
  /** Radius of the ground, from the center of the body. */
  ground: number;
  /** Radius of the top of the atmosphere. */
  top: number;
  rayleigh: Rgb;
  rayleighHeight: number;
  /** The light that dust and haze scatter, and the light that they remove. */
  mieScatter: Rgb;
  mieExtinct: Rgb;
  mieHeight: number;
  /** How much the dust scatters forward, from 0 (all directions) to 1. */
  mieG: Rgb;
  ozone: Rgb;
  ozoneCenter: number;
  ozoneWidth: number;
}

/** The atmosphere of Earth. */
export const AIR: AirModel = {
  ground: 6371,
  top: 6471,
  rayleigh: [5.802e-3, 13.558e-3, 33.1e-3],
  rayleighHeight: 8,
  mieScatter: [3.996e-3, 3.996e-3, 3.996e-3],
  mieExtinct: [4.4e-3, 4.4e-3, 4.4e-3],
  mieHeight: 1.2,
  mieG: [0.8, 0.8, 0.8],
  ozone: [0.65e-3, 1.881e-3, 0.085e-3],
  ozoneCenter: 25,
  ozoneWidth: 15,
};

export const TRANSMITTANCE_SIZE = [256, 64] as const;
export const SCATTER_SIZE = 32;

function createTexture(data: Float32Array, width: number, height: number): DataTexture {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(data[i]!);
  const texture = new DataTexture(half, width, height, RGBAFormat, HalfFloatType);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** The lookup tables of the atmosphere, for the shaders and for the lighting on the processor. */
export function createAirTables(air: AirModel) {
  const H = Math.sqrt(air.top ** 2 - air.ground ** 2);
  function medium(altitude: number) {
    const h = Math.max(altitude, 0);
    const rayleigh = Math.exp(-h / air.rayleighHeight);
    const mie = Math.exp(-h / air.mieHeight);
    const ozone = Math.max(0, 1 - Math.abs(h - air.ozoneCenter) / air.ozoneWidth);
    const scatter = air.rayleigh.map((b, i) => b * rayleigh + air.mieScatter[i]! * mie);
    const extinct = air.rayleigh.map((b, i) => b * rayleigh + air.mieExtinct[i]! * mie + air.ozone[i]! * ozone);
    return { scatter, extinct };
  }

  /** The distance from radius `r` along the zenith cosine `mu` to the top of the atmosphere. */
  const toTop = (r: number, mu: number) => -r * mu + Math.sqrt(Math.max(r * r * (mu * mu - 1) + air.top ** 2, 0));

  function integrateTransmittance(r: number, mu: number): number[] {
    const length = toTop(r, mu);
    const steps = 40;
    const depth = [0, 0, 0];
    for (let i = 0; i < steps; i++) {
      const t = ((i + 0.5) / steps) * length;
      const { extinct } = medium(Math.sqrt(r * r + t * t + 2 * r * mu * t) - air.ground);
      for (let c = 0; c < 3; c++) depth[c]! += extinct[c]! * (length / steps);
    }
    return depth.map((d) => Math.exp(-d));
  }

  const [width, height] = TRANSMITTANCE_SIZE;
  const table = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const rho = (y / (height - 1)) * H;
    const r = Math.sqrt(rho * rho + air.ground ** 2);
    for (let x = 0; x < width; x++) {
      const dmin = air.top - r;
      const d = dmin + (x / (width - 1)) * (rho + H - dmin);
      const mu = d === 0 ? 1 : Math.min(Math.max((H * H - rho * rho - d * d) / (2 * r * d), -1), 1);
      table.set([...integrateTransmittance(r, mu), 1], (y * width + x) * 4);
    }
  }

  /** The transmittance to space from radius `r`. It is zero when the planet hides the direction. */
  function transmittance(r: number, mu: number, out: number[] = [0, 0, 0]): number[] {
    if (r > air.top) {
      const b = r * mu;
      const disc = b * b - r * r + air.top ** 2;
      if (b >= 0 || disc <= 0) return out.fill(1);
      const t = -b - Math.sqrt(disc);
      mu = (b + t) / air.top;
      r = air.top;
    }
    r = Math.max(r, air.ground + 0.001);
    const rho = Math.sqrt(r * r - air.ground ** 2);
    const horizon = -rho / r;
    const soft = Math.min(Math.max((mu - horizon + 0.006) / 0.012, 0), 1);
    const m = Math.max(mu, horizon);
    const dmin = air.top - r;
    const u = Math.min(Math.max((toTop(r, m) - dmin) / (rho + H - dmin), 0), 1);
    const x = u * (width - 1);
    const y = (rho / H) * (height - 1);
    const x0 = Math.min(Math.floor(x), width - 2);
    const y0 = Math.min(Math.floor(y), height - 2);
    const fx = x - x0;
    const fy = y - y0;
    for (let c = 0; c < 3; c++) {
      const at = (i: number, j: number) => table[((y0 + j) * width + x0 + i) * 4 + c]!;
      out[c] = ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy) * soft * soft * (3 - 2 * soft);
    }
    return out;
  }

  const directions = Array.from({ length: 64 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 64;
    const a = i * 2.39996323;
    return new Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
  });
  const scatter = new Float32Array(SCATTER_SIZE * SCATTER_SIZE * 4);
  const sun = new Vector3();
  const point = new Vector3();
  const light = [0, 0, 0];
  for (let y = 0; y < SCATTER_SIZE; y++) {
    const r = air.ground + Math.max((y / (SCATTER_SIZE - 1)) * (air.top - air.ground), 0.01);
    for (let x = 0; x < SCATTER_SIZE; x++) {
      const muSun = (x / (SCATTER_SIZE - 1)) * 2 - 1;
      sun.set(Math.sqrt(1 - muSun * muSun), muSun, 0);
      const second = [0, 0, 0];
      const transfer = [0, 0, 0];
      for (const d of directions) {
        const b = r * d.y;
        const toGround = b < 0 ? b * b - r * r + air.ground ** 2 : -1;
        const length = toGround >= 0 ? -b - Math.sqrt(toGround) : toTop(r, d.y);
        const through = [1, 1, 1];
        const steps = 20;
        const dt = length / steps;
        for (let i = 0; i < steps; i++) {
          point.copy(d).multiplyScalar((i + 0.5) * dt);
          point.y += r;
          const radius = point.length();
          const { scatter: s, extinct } = medium(radius - air.ground);
          transmittance(radius, point.dot(sun) / radius, light);
          for (let c = 0; c < 3; c++) {
            const step = Math.exp(-extinct[c]! * dt);
            const weight = (through[c]! * (1 - step)) / Math.max(extinct[c]!, 1e-9);
            second[c]! += (weight * s[c]! * light[c]!) / (4 * Math.PI * directions.length);
            transfer[c]! += (weight * s[c]!) / directions.length;
            through[c]! *= step;
          }
        }
        if (toGround >= 0) {
          point.copy(d).multiplyScalar(length);
          point.y += r;
          const mu = point.dot(sun) / point.length();
          transmittance(air.ground + 0.001, mu, light);
          for (let c = 0; c < 3; c++) second[c]! += (through[c]! * light[c]! * Math.max(mu, 0) * 0.2) / (Math.PI * directions.length);
        }
      }
      scatter.set([...second.map((v, c) => v / (1 - transfer[c]!)), 1], (y * SCATTER_SIZE + x) * 4);
    }
  }

  return { air, transmittance, transmittanceTexture: createTexture(table, width, height), scatterTexture: createTexture(scatter, SCATTER_SIZE, SCATTER_SIZE) };
}

export type AirTables = ReturnType<typeof createAirTables>;
