import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector3 } from 'three';

const SIZE = 64;
const CELLS = 8;

function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Packs a periodic height field as a texture: the gradient in RGB and the height in A. */
function pack(height: (p: Vector3) => number): Data3DTexture {
  const field = new Float32Array(SIZE ** 3);
  const p = new Vector3();
  for (let z = 0; z < SIZE; z++)
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) field[(z * SIZE + y) * SIZE + x] = height(p.set(x, y, z).multiplyScalar(CELLS / SIZE));
  const at = (x: number, y: number, z: number) => field[((((z + SIZE) % SIZE) * SIZE + ((y + SIZE) % SIZE)) * SIZE) + ((x + SIZE) % SIZE)]!;
  const data = new Uint8Array(SIZE ** 3 * 4);
  const byte = (v: number) => Math.round(Math.min(Math.max(v, -1), 1) * 127.5 + 127.5);
  for (let z = 0; z < SIZE; z++)
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const o = ((z * SIZE + y) * SIZE + x) * 4;
        data[o] = byte((at(x + 1, y, z) - at(x - 1, y, z)) * 2);
        data[o + 1] = byte((at(x, y + 1, z) - at(x, y - 1, z)) * 2);
        data[o + 2] = byte((at(x, y, z + 1) - at(x, y, z - 1)) * 2);
        data[o + 3] = byte(at(x, y, z));
      }
  const texture = new Data3DTexture(data, SIZE, SIZE, SIZE);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** A periodic fractal noise with heights from about -1 to 1. */
export function createNoiseTexture(): Data3DTexture {
  const next = random(7);
  const octaves = [1, 2, 4].map((scale) => ({ scale, size: CELLS * scale, values: Float32Array.from({ length: (CELLS * scale) ** 3 }, () => next() * 2 - 1) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return pack((p) => {
    let sum = 0;
    for (const { scale, size, values } of octaves) {
      const x = p.x * scale, y = p.y * scale, z = p.z * scale;
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
      const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
      const v = (i: number, j: number, k: number) => values[((((iz + k) % size) * size + ((iy + j) % size)) * size) + ((ix + i) % size)]!;
      const mix = (a: number, b: number, t: number) => a + (b - a) * t;
      sum +=
        mix(mix(mix(v(0, 0, 0), v(1, 0, 0), fx), mix(v(0, 1, 0), v(1, 1, 0), fx), fy), mix(mix(v(0, 0, 1), v(1, 0, 1), fx), mix(v(0, 1, 1), v(1, 1, 1), fx), fy), fz) /
        scale ** 0.8;
    }
    return sum * 0.9;
  });
}

/** A periodic field of round craters with raised rims. */
export function createCraterTexture(): Data3DTexture {
  const next = random(11);
  const craters = Array.from({ length: CELLS ** 3 }, () => ({ x: next(), y: next(), z: next(), r: 0.15 + 0.55 * next() ** 3 }));
  return pack((p) => {
    let height = 0;
    const cx = Math.floor(p.x), cy = Math.floor(p.y), cz = Math.floor(p.z);
    const wrap = (v: number) => (v + CELLS) % CELLS;
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const c = craters[(wrap(cz + k) * CELLS + wrap(cy + j)) * CELLS + wrap(cx + i)]!;
          const d = Math.hypot(cx + i + c.x - p.x, cy + j + c.y - p.y, cz + k + c.z - p.z) / c.r;
          const bowl = d < 1 ? (d * d - 1) * 0.9 : 0;
          height += (bowl + 0.45 * Math.exp(-((d - 1) ** 2) * 14)) * Math.sqrt(c.r);
        }
    return height;
  });
}
