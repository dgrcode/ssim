import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Vector3 } from 'three';
import { float, mx_noise_float, time, vec3, vertexColor } from 'three/tsl';
import type { Site } from '../core/sites';
import { EARTH_LANDING_SPOT, SHIP_LANDING_SPOT } from '../vehicle/layout';
import { seeded } from './look';
import { litMaterial } from './materials';
import { createPlanetGround } from './planet-ground';
import type { Item, Kind } from './scatter';
import { paintGeometry, type Ground } from './terrain';
import type { Paint } from './terrain-grid';
import { coastline, earthRelief, noise, SEA_LEVEL } from './terrain-height';

/** The height of the pad surfaces that the vehicle module draws, or -Infinity away from a pad. */
function padHeight(x: number, z: number): number {
  if ([EARTH_LANDING_SPOT, SHIP_LANDING_SPOT].some((spot) => Math.hypot(x - spot.x, z - spot.z) < 30)) return 0.14;
  return Math.hypot(x, z + 10) < 125 ? 0.1 : -Infinity;
}

const groundColor = (flatRadius: number): Paint => (x, z, _height, out) => {
  const shore = coastline(z, flatRadius) - x;
  const patch = noise(x / 38, z / 38, 91);
  const fine = noise(x / 7, z / 7, 92);
  const grass = out.setHex(0x5d7436).lerp(new Color(0x8b8f4e), patch).lerp(new Color(0x46602b), Math.max(0, fine - 0.55));
  const dry = Math.max(0, noise(x / 130, z / 130, 93) - 0.62) * 1.8;
  grass.lerp(new Color(0xb3a06a), Math.min(1, dry));
  const sandiness = Math.min(1, Math.max(0, (260 + (patch - 0.5) * 120 + (fine - 0.5) * 40 - shore) / 70));
  grass.lerp(new Color(0xd6c194).lerp(new Color(0xc2ab7c), fine), sandiness);
  if (shore < 14) grass.lerp(new Color(0x8f7a55), Math.min(1, (14 - shore) / 10));
  if (shore < -20) grass.lerp(new Color(0x2e5a5c), Math.min(1, (-20 - shore) / 120));
  return grass;
};

function rockGeometry(seed: number, base: number) {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(0.7 + noise(v.x * 2 + v.y * 1.3, v.z * 2 - v.y, seed) * 0.65);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return paintGeometry(g, () => new Color(base));
}

function tuftGeometry() {
  const random = seeded(5);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let blade = 0; blade < 9; blade++) {
    const a = random() * Math.PI * 2;
    const reach = random() * 0.8;
    const bx = Math.cos(a) * reach * 0.6;
    const bz = Math.sin(a) * reach * 0.6;
    const side = 0.09;
    const tip = [bx * 2.1, 0.7 + random() * 0.6, bz * 2.1] as const;
    const left = [bx - Math.sin(a) * side, 0, bz + Math.cos(a) * side] as const;
    const right = [bx + Math.sin(a) * side, 0, bz - Math.cos(a) * side] as const;
    for (const tri of [[left, right, tip], [right, left, tip]]) {
      for (const v of tri) {
        positions.push(...v);
        normals.push(0, 1, 0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  return paintGeometry(g, (y) => new Color(0x4c6128).lerp(new Color(0xaeb368), Math.min(1, y)));
}

/** Grass, bushes, and the stones on the beach. */
function plants(flatRadius: number, quality: number): Kind[] {
  const inland = (x: number, z: number) => coastline(z, flatRadius) - x;
  const clear = (x: number, z: number) => padHeight(x, z) < 0;
  const plain = () => litMaterial(vec3(vertexColor()), float(0.95));
  const tufts = (count: number, seed: number, reach: number, size: number): Kind => ({
    count: count * quality, seed, reach, geometry: tuftGeometry(), material: plain(), castShadow: false,
    make(x, z, random) {
      if (!clear(x, z) || inland(x, z) < 170 || noise(x / 22, z / 22, 95) < 0.42) return null;
      const width = size * (0.6 + random() * 0.8);
      return { size: [width, width * (0.8 + random() * 0.6), width], turn: random() * 7, rise: 0, look: 0.85 + random() * 0.3 };
    },
  });
  const stone = (width: number, squash: number, sink: number, tint: number, turn: number): Item => ({ size: [width, width * squash, width], turn, rise: -width * sink, look: tint });
  return [
    tufts(11000, 11, 130, 0.3),
    tufts(9000, 12, 420, 0.5),
    {
      count: 1700 * quality, seed: 14, reach: 1700, geometry: rockGeometry(21, 0x6f8c42), material: plain(),
      make: (x, z, random) => (Math.hypot(x, z) < 260 || inland(x, z) < 230 || noise(x / 140, z / 140, 96) < 0.55 ? null : stone(0.5 + random() * 1.4, 0.55 + random() * 0.4, 0.2, 0.8 + random() * 0.4, random() * 7)),
    },
    {
      count: 5000 * quality, seed: 15, reach: 240, geometry: rockGeometry(22, 0xc9b9a0), material: plain(),
      make(x, z, random) {
        const shore = inland(x, z) - 3;
        if (shore < 0 || shore > 200 || random() > (1 - shore / 200) ** 2) return null;
        return stone(0.03 + random() ** 3 * 0.12, 0.5, 0.1, 0.8 + random() * 0.6, random() * 7);
      },
    },
  ];
}

/** Builds the visible ground and the sea of the Earth. */
export function buildEarthTerrain(site: Site, radius: number, lowQuality: boolean): Ground {
  const { flatRadius } = site;
  return createPlanetGround(site, radius, lowQuality, {
    ground: {
      relief: earthRelief,
      paint: groundColor(flatRadius),
      material: (color, place) => {
        const grain = mx_noise_float(place.mul(3.1)).mul(0.14)
          .add(mx_noise_float(place.mul(0.31)).mul(0.1))
          .add(mx_noise_float(place.mul(11)).mul(0.07))
          .add(1);
        return litMaterial(color.mul(grain), float(0.96));
      },
    },
    sea: {
      // Below the land, the sea is deeper, so that the two surfaces never touch.
      relief: (x, z) => SEA_LEVEL - Math.min(30, Math.max(0, coastline(z, flatRadius) - x - 60) * 0.05),
      paint: (x, z, _height, out) => out.setHex(0x3f8f94).lerp(new Color(0x14405e), Math.min(1, Math.max(0, (x - coastline(z, flatRadius)) / 260))),
      material: (color, place) => {
        const waves = mx_noise_float(vec3(place.x.mul(0.21).add(time.mul(0.35)), place.z.mul(0.09), time.mul(0.2))).mul(0.16)
          .add(mx_noise_float(vec3(place.x.mul(0.9).sub(time.mul(0.5)), place.z.mul(0.5), time.mul(0.3))).mul(0.08))
          .add(1);
        return litMaterial(color.mul(waves), float(0.22));
      },
    },
    pad: padHeight,
    kinds: () => plants(flatRadius, lowQuality ? 0.4 : 1),
    fade: [2500, 5500],
  });
}
