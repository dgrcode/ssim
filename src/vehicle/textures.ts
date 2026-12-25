/** Textures that the code generates for the vehicle and the launch sites. */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

export interface SurfaceTextures {
  map: CanvasTexture;
  /** Green is roughness and blue is metalness. */
  orm: CanvasTexture;
  normal: CanvasTexture;
}

export function hash(x: number, y: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise from 0 to 1. `periodX` makes the noise repeat along x. */
export function noise(x: number, y: number, periodX = 1 << 20): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const a = ((x0 % periodX) + periodX) % periodX;
  const b = (a + 1) % periodX;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash(a, y0) + (hash(b, y0) - hash(a, y0)) * u;
  const bottom = hash(a, y0 + 1) + (hash(b, y0 + 1) - hash(a, y0 + 1)) * u;
  return top + (bottom - top) * v;
}

interface Texel {
  r: number;
  g: number;
  b: number;
  roughness: number;
  metalness: number;
  /** Height in m. */
  height: number;
}

const TILE_WIDTH = 0.34;
const TILE_ROW = TILE_WIDTH * Math.sqrt(3);

/** The size in m of the area that one repeat of the flat tile texture covers. */
export const TILE_PATCH: readonly [number, number] = [TILE_WIDTH * 10, TILE_ROW * 6];

/** Writes the texel of a hexagonal ceramic tile surface at the point (s, y) in m. */
function tileTexel(s: number, y: number, columns: number, rows: number, out: Texel): void {
  const w = TILE_WIDTH;
  const col = Math.floor(s / w);
  const row = Math.floor(y / TILE_ROW);
  const ax = s - (col + 0.5) * w;
  const ay = y - (row + 0.5) * TILE_ROW;
  const col2 = Math.floor(s / w - 0.5);
  const row2 = Math.floor(y / TILE_ROW - 0.5);
  const bx = s - (col2 + 1) * w;
  const by = y - (row2 + 1) * TILE_ROW;
  const first = ax * ax + ay * ay < bx * bx + by * by;
  const x = first ? ax : bx;
  const z = first ? ay : by;
  const wrap = (n: number, p: number) => ((n % p) + p) % p;
  const ix = wrap(first ? col * 2 : col2 * 2 + 1, columns * 2);
  const iy = wrap(first ? row * 2 : row2 * 2 + 1, rows * 2);
  const edge = w / 2 - Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(z) * 0.866);
  const h = hash(ix, iy);
  const h2 = hash(ix + 91, iy + 17);
  if (edge < 0.011) {
    out.r = out.g = out.b = 16;
    out.roughness = 0.9;
    out.metalness = 0;
    out.height = 0;
    return;
  }
  const grain = noise(s * 45, y * 45) * 7 - 3.5;
  const replaced = h2 < 0.012;
  const base = (replaced ? 90 : 45 + h * 18) + grain;
  out.r = base;
  out.g = base + 1;
  out.b = base + 4;
  out.roughness = 0.42 + h2 * 0.25;
  out.metalness = 0.05;
  out.height = 0.012 * Math.min(edge / 0.03, 1) + (hash(ix + 3, iy) - 0.5) * x * 0.06 + (hash(ix, iy + 5) - 0.5) * z * 0.06;
}

/** Writes the texel of a brushed stainless steel surface with weld rings. */
function steelTexel(s: number, y: number, circumference: number, out: Texel): void {
  const ringHeight = 1.83;
  const ring = Math.floor(y / ringHeight);
  const inRing = y - ring * ringHeight;
  const ringEdge = Math.min(inRing, ringHeight - inRing);
  const offset = hash(ring, 7) * circumference;
  const sheet = circumference / 3;
  const along = (s + offset) % circumference;
  const panel = Math.floor(along / sheet);
  const inSheet = along - panel * sheet;
  const seam = Math.min(inSheet, sheet - inSheet);
  const tone = (hash(ring, panel + 31) - 0.5) * 16 + (hash(ring, 3) - 0.5) * 10;
  const period = Math.round(circumference * 1.3);
  const streak = (noise(s * 1.3, y * 38, period) - 0.5) * 13 + (noise(s * 4, y * 130) - 0.5) * 9;
  const blotch = noise(s * 0.45, y * 0.6, Math.round(circumference * 0.45)) - 0.5;
  let v = 188 + tone + streak + blotch * 14;
  let roughness = 0.27 + blotch * 0.12 + streak * 0.003 + hash(ring, panel) * 0.05;
  let warm = 0;
  let height = (noise(s * 0.9, y * 1.1, Math.round(circumference * 0.9)) - 0.5) * 0.018 + (noise(s * 0.3, y * 2.4) - 0.5) * 0.01;
  const weld = Math.min(ringEdge, seam);
  if (weld < 0.14) {
    const tint = 1 - weld / 0.14;
    warm = tint * tint * 14;
    roughness += tint * 0.1;
  }
  if (weld < 0.028) {
    v -= 42 - hash(Math.floor(s * 30), Math.floor(y * 30)) * 24;
    roughness = 0.5;
    height += 0.006 * (1 - weld / 0.028);
  }
  out.r = v + warm * 0.6;
  out.g = v + warm * 0.1;
  out.b = v - warm - 2;
  out.roughness = roughness;
  out.metalness = 1;
  out.height = height;
}

function canvasTexture(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, color: boolean): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0);
  const texture = new CanvasTexture(canvas);
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function bake(width: number, height: number, meters: readonly [number, number], texel: (s: number, y: number, out: Texel) => void): SurfaceTextures {
  const map = new Uint8ClampedArray(width * height * 4);
  const orm = new Uint8ClampedArray(width * height * 4);
  const normal = new Uint8ClampedArray(width * height * 4);
  const heights = new Float32Array(width * height);
  const t: Texel = { r: 0, g: 0, b: 0, roughness: 0, metalness: 0, height: 0 };
  const ds = meters[0] / width;
  const dy = meters[1] / height;
  for (let j = 0; j < height; j++) {
    const y = meters[1] - (j + 0.5) * dy;
    for (let i = 0; i < width; i++) {
      texel((i + 0.5) * ds, y, t);
      const k = (j * width + i) * 4;
      map[k] = t.r;
      map[k + 1] = t.g;
      map[k + 2] = t.b;
      orm[k + 1] = t.roughness * 255;
      orm[k + 2] = t.metalness * 255;
      map[k + 3] = orm[k + 3] = normal[k + 3] = 255;
      heights[j * width + i] = t.height;
    }
  }
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const left = heights[j * width + ((i + width - 1) % width)]!;
      const right = heights[j * width + ((i + 1) % width)]!;
      const up = heights[Math.max(j - 1, 0) * width + i]!;
      const down = heights[Math.min(j + 1, height - 1) * width + i]!;
      const nx = -(right - left) / (2 * ds);
      const ny = -(up - down) / (2 * dy);
      const length = Math.hypot(nx, ny, 1);
      const k = (j * width + i) * 4;
      normal[k] = (nx / length) * 127.5 + 127.5;
      normal[k + 1] = (ny / length) * 127.5 + 127.5;
      normal[k + 2] = (1 / length) * 127.5 + 127.5;
    }
  }
  return { map: canvasTexture(map, width, height, true), orm: canvasTexture(orm, width, height, false), normal: canvasTexture(normal, width, height, false) };
}

/**
 * The skin of a cylinder. u goes around the hull, with u = 0.5 at local +Z. v goes from the engine end to `height`.
 * With `tiles`, the side that faces +Z has ceramic tiles.
 */
export function hullTextures(radius: number, height: number, tiles: boolean, width: number, rows: number): SurfaceTextures {
  const circumference = 2 * Math.PI * radius;
  const columns = Math.round(circumference / TILE_WIDTH);
  const stretch = (columns * TILE_WIDTH) / circumference;
  return bake(width, rows, [circumference, height], (s, y, out) => {
    const angle = (s / circumference - 0.5) * 2 * Math.PI;
    const ragged = Math.floor(y / (TILE_ROW / 2)) % 2 === 0 ? 0.02 : -0.02;
    if (tiles && Math.abs(angle) < 1.66 + ragged) tileTexel(s * stretch, y, columns, 1 << 12, out);
    else steelTexel(s, y, circumference, out);
  });
}

export function tilePatchTextures(): SurfaceTextures {
  return bake(512, 512, TILE_PATCH, (s, y, out) => tileTexel(s, y, 10, 6, out));
}

/** The size in m of one repeat of the plain steel texture. */
export const STEEL_PATCH = 8;

export function steelPatchTextures(): SurfaceTextures {
  return bake(512, 512, [STEEL_PATCH, STEEL_PATCH], (s, y, out) => steelTexel(s, y, STEEL_PATCH, out));
}

/** Concrete or regolith pavement with slab joints. One repeat covers `size` m. */
export function slabTexture(size: number, slab: number, base: readonly [number, number, number]): CanvasTexture {
  const px = 1024;
  const data = new Uint8ClampedArray(px * px * 4);
  const cells = Math.round(size / slab);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const u = i / px;
      const v = j / px;
      const sx = (u * cells) % 1;
      const sy = (v * cells) % 1;
      const joint = Math.min(sx, 1 - sx, sy, 1 - sy) * slab < 0.12;
      const tone = (hash(Math.floor(u * cells), Math.floor(v * cells)) - 0.5) * 18;
      const grain = (noise(u * 340, v * 340, 340) - 0.5) * 22 + (noise(u * 24, v * 24, 24) - 0.5) * 26 + (noise(u * 6, v * 6, 6) - 0.5) * 24;
      const k = (j * px + i) * 4;
      const shade = tone + grain - (joint ? 38 : 0);
      data[k] = base[0] + shade;
      data[k + 1] = base[1] + shade;
      data[k + 2] = base[2] + shade;
      data[k + 3] = 255;
    }
  }
  return canvasTexture(data, px, px, true);
}

/** A soft cloud puff. The color is white and the alpha has the shape. */
export function puffTexture(): CanvasTexture {
  const px = 128;
  const data = new Uint8ClampedArray(px * px * 4);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const x = (i / px) * 2 - 1;
      const y = (j / px) * 2 - 1;
      const n = noise(i / 14, j / 14) * 0.6 + noise(i / 6, j / 6) * 0.3 + noise(i / 3, j / 3) * 0.1;
      const r = Math.hypot(x, y) + (n - 0.5) * 0.7;
      const a = Math.min(Math.max((0.95 - r) / 0.55, 0), 1);
      const shade = 190 + n * 65 - y * 35;
      const k = (j * px + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = shade;
      data[k + 3] = a * a * (3 - 2 * a) * 255;
    }
  }
  return canvasTexture(data, px, px, true);
}

/** A smooth round light with a white color and a radial alpha. */
export function glowTexture(): CanvasTexture {
  const px = 128;
  const data = new Uint8ClampedArray(px * px * 4);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const r = Math.hypot((i / px) * 2 - 1, (j / px) * 2 - 1);
      const k = (j * px + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.pow(Math.max(1 - r, 0), 2.2) * 255;
    }
  }
  return canvasTexture(data, px, px, true);
}
