// The maps of the moons and of Pluto. scripts/space-textures.mjs calls this module. See CREDITS.md for the sources.
//
// Each output map is equirectangular and has the frame of `directionFromLatLon` in src/core/sites.ts:
// north is at the top, east longitude increases to the right, the left edge is 180°, and longitude 0° is at the center.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WIDTH = 4096;
const HEIGHT = 2048;
const SIZE = WIDTH * HEIGHT;
const magick = (args) => execFileSync('magick', args, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });

/** B−V and V−R (Johnson system) of the Sun. */
const SUN = [0.65, 0.52];

const USGS = 'https://planetarymaps.usgs.gov/mosaic/';
const PIA = (n) => `https://images-assets.nasa.gov/image/PIA${n}/PIA${n}~orig.jpg`;
const NASA3D = (name) => `https://github.com/nasa/NASA-3D-Resources/tree/master/Images%20and%20Textures/${name}`;

/**
 * One map for each body.
 * - `file`, `from`: the name of the source image in the source directory, and its address.
 * - `center`: the east longitude at the center of the source image.
 * - `color`: [B−V, V−R] of the body. The mean color of the output has these color indices.
 *   `undefined` keeps the mean color of the source.
 * - `albedo`: the geometric albedo. It sets the mean brightness of the output.
 * - `local`: the part of the color variation of the source that stays, from 0 to 1.
 * - `gap`: a source pixel with no channel above this value has no data. `undefined` means that the source is complete.
 * - `blank`: finds pixels without data that are not black.
 * - `trim`: the width in pixels of the edge of the data that the script replaces. The default is 6.
 * - `steps`: the rows of the output where the source has a step in brightness.
 * - `level`: the part of the large brightness variation of the source that the script removes.
 * - `darkRed`: how much redder the dark areas are than the mean color.
 * - `grayParts`: the source has areas without color. They get the mean color of the body.
 * - `redCap`: makes the north pole dark red, as Mordor Macula on Charon.
 */
const BODIES = [
  { id: 'phobos', file: 'Phobos_Viking_Mosaic_40ppd_DLRcontrol.tif', from: USGS, center: 0, color: [0.86, 0.61], albedo: 0.071 },
  { id: 'deimos', file: 'Deimos.tif', from: NASA3D('Mars - Deimos'), center: 0, color: [0.82, 0.6], albedo: 0.068, blank: deimosBlank, level: 0.8, steps: [455, 1593] },
  { id: 'io', file: 'Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif', from: USGS, center: 0, color: [1.17, 0.66], albedo: 0.62, local: 0.85 },
  { id: 'europa', file: 'Europa_Voyager_GalileoSSI_global_mosaic_500m.tif', from: USGS, center: 180, color: [0.87, 0.57], albedo: 0.68, gap: 3, blank: flatBlank, darkRed: 0.45 },
  { id: 'ganymede', file: 'Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif', from: USGS, center: 180, color: [0.83, 0.59], albedo: 0.44, local: 0.7, grayParts: true, gap: 3 },
  { id: 'callisto', file: 'Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif', from: USGS, center: 180, color: [0.86, 0.61], albedo: 0.19, gap: 3 },
  { id: 'mimas', file: 'PIA18437.jpg', from: PIA(18437), center: 180, color: [0.7, 0.52], albedo: 0.96, local: 0.15 },
  { id: 'enceladus', file: 'PIA18435.jpg', from: PIA(18435), center: 180, color: [0.62, 0.5], albedo: 1.375, local: 0.2 },
  { id: 'tethys', file: 'PIA18439.jpg', from: PIA(18439), center: 180, color: [0.735, 0.49], albedo: 1.23, local: 0.2 },
  { id: 'dione', file: 'PIA18434.jpg', from: PIA(18434), center: 180, color: [0.71, 0.48], albedo: 1.0, local: 0.2 },
  { id: 'rhea', file: 'PIA18438.jpg', from: PIA(18438), center: 180, color: [0.76, 0.61], albedo: 0.95, local: 0.2 },
  { id: 'titan', file: 'Titan_ISS_P19658_Mosaic_Global_4km.tif', from: USGS, center: 180, color: [0.95, 0.66], albedo: 0.15, blank: flatBlank },
  { id: 'iapetus', file: 'PIA18436.jpg', from: PIA(18436), center: 180, color: [0.71, 0.52], albedo: 0.2, local: 0.3 },
  { id: 'miranda', file: 'Miranda.tif', from: NASA3D('Uranus - Miranda'), center: 0, color: [0.65, 0.5], albedo: 0.32, gap: 8, trim: 24 },
  { id: 'ariel', file: 'Ariel.tif', from: NASA3D('Uranus - Ariel'), center: 0, color: [0.65, 0.5], albedo: 0.39, gap: 8, trim: 24 },
  { id: 'umbriel', file: 'Umbriel.tif', from: NASA3D('Uranus - Umbriel'), center: 0, color: [0.65, 0.5], albedo: 0.21, gap: 8, trim: 24 },
  { id: 'titania', file: 'Titania.tif', from: NASA3D('Uranus - Titania'), center: 0, color: [0.62, 0.52], albedo: 0.27, gap: 8, trim: 24 },
  { id: 'oberon', file: 'Oberon.tif', from: NASA3D('Uranus - Oberon'), center: 0, color: [0.65, 0.49], albedo: 0.23, gap: 8, trim: 24 },
  { id: 'triton', file: 'Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif', from: USGS, center: 0, color: [0.77, 0.58], albedo: 0.72, local: 0.5, gap: 3, trim: 16 },
  { id: 'pluto', file: 'PIA11707.jpg', from: PIA(11707), center: 180, albedo: 0.52, local: 0.75, gap: 3 },
  { id: 'charon', file: 'Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif', from: USGS, center: 0, color: [0.71, 0.51], albedo: 0.38, gap: 3, redCap: true },
];

/** Makes the maps of all bodies that have their source image in `source`. `only` limits the list of ids. */
export function moonTextures(source, target, only) {
  for (const body of BODIES) {
    if (only && !only.includes(body.id)) continue;
    const from = join(source, body.file);
    if (!existsSync(from)) {
      console.warn(`${body.id}: no ${body.file}, get it from ${body.from}`);
      continue;
    }
    const pixels = read(from, body);
    heal(pixels, 0);
    if (body.center === 180) heal(pixels, WIDTH / 2);
    if (body.steps) removeSteps(pixels, body.steps);
    if (body.gap !== undefined || body.blank) fill(pixels, body);
    if (body.level) level(pixels, body.level);
    const out = paint(pixels, body);
    const raw = join(source, `${body.id}.rgb`);
    writeFileSync(raw, out.bytes);
    const input = ['-size', `${WIDTH}x${HEIGHT}`, '-depth', '8', `rgb:${raw}`, '-strip', '-sampling-factor', '4:2:0'];
    magick([...input, '-quality', '84', '-define', 'jpeg:extent=2500kb', join(target, `4k_${body.id}.jpg`)]);
    magick([...input, '-resize', '1024x512', '-quality', '86', join(target, `1k_${body.id}.jpg`)]);
    rmSync(raw);
    console.log(`${body.id}: mean linear ${out.mean.map((v) => v.toFixed(3)).join(' ')}, without data ${(100 * (pixels.missing ?? 0)).toFixed(1)} %`);
  }
}

/** Reads the source as three channels of sRGB values from 0 to 1, with longitude 0° at the center. */
function read(from, { center }) {
  const bytes = magick([`${from}[0]`, '-resize', `${WIDTH}x${HEIGHT}!`, '-roll', `+${center === 180 ? WIDTH / 2 : 0}+0`, '-colorspace', 'sRGB', '-type', 'TrueColor', '-depth', '8', 'rgb:-']);
  const channels = [0, 1, 2].map(() => new Float32Array(SIZE));
  for (let i = 0; i < SIZE; i++) for (let c = 0; c < 3; c++) channels[c][i] = bytes[i * 3 + c] / 255;
  return { channels };
}

/** Replaces the columns next to `column` by a blend of the two sides. Some sources have a line at their edges. */
function heal({ channels }, column) {
  const at = (x) => (x + WIDTH) % WIDTH;
  for (const v of channels)
    for (let y = 0; y < HEIGHT; y++) {
      const row = y * WIDTH;
      const left = v[row + at(column - 4)];
      const right = v[row + at(column + 3)];
      for (let k = 1; k < 7; k++) v[row + at(column - 4 + k)] = left + ((right - left) * k) / 7;
    }
}

/** Moves the rows near each step, so that the two sides of the step agree. */
function removeSteps({ channels }, rows) {
  const reach = 160;
  for (const v of channels)
    for (const row of rows) {
      const step = new Float32Array(WIDTH);
      for (let x = 0; x < WIDTH; x++) for (let k = 0; k < 6; k++) step[x] += (v[(row + 3 + k) * WIDTH + x] - v[(row - 3 - k) * WIDTH + x]) / 6;
      for (let y = row - reach; y < row + reach; y++) {
        const half = (y < row ? 0.5 : -0.5) * (1 - Math.abs(y - row) / reach);
        for (let x = 0; x < WIDTH; x++) v[y * WIDTH + x] = Math.min(Math.max(v[y * WIDTH + x] + step[x] * half, 0), 1);
      }
    }
}

/** A box blur, three times. The columns wrap, and the rows stop at the poles. */
function blur(values, radius) {
  let from = Float32Array.from(values);
  let to = new Float32Array(SIZE);
  const span = 2 * radius + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < HEIGHT; y++) {
      const row = y * WIDTH;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += from[row + ((k + WIDTH) % WIDTH)];
      for (let x = 0; x < WIDTH; x++) {
        to[row + x] = sum / span;
        sum += from[row + ((x + radius + 1) % WIDTH)] - from[row + ((x - radius + WIDTH) % WIDTH)];
      }
    }
    for (let x = 0; x < WIDTH; x++) {
      const at = (y) => to[Math.min(Math.max(y, 0), HEIGHT - 1) * WIDTH + x];
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += at(k);
      for (let y = 0; y < HEIGHT; y++) {
        from[y * WIDTH + x] = sum / span;
        sum += at(y + radius + 1) - at(y - radius);
      }
    }
  }
  return from;
}

/** The mean of the values with weight, around each pixel. */
function localMean(values, weight, radius) {
  const top = blur(values.map((v, i) => v * weight[i]), radius);
  const bottom = blur(weight, radius);
  return { mean: top.map((v, i) => v / Math.max(bottom[i], 1e-6)), cover: bottom };
}

/** The approximate distance in pixels from each pixel with data to the nearest pixel without data. */
function distanceToGap(valid) {
  const d = Float32Array.from(valid, (v) => (v ? 1e9 : 0));
  const relax = (i, x, y, dx, dy, cost) => {
    if (y + dy < 0 || y + dy >= HEIGHT) return;
    const v = d[(y + dy) * WIDTH + ((x + dx + WIDTH) % WIDTH)] + cost;
    if (v < d[i]) d[i] = v;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        const i = y * WIDTH + x;
        relax(i, x, y, -1, 0, 1);
        relax(i, x, y, 0, -1, 1);
        relax(i, x, y, -1, -1, 1.414);
        relax(i, x, y, 1, -1, 1.414);
      }
    for (let y = HEIGHT - 1; y >= 0; y--)
      for (let x = WIDTH - 1; x >= 0; x--) {
        const i = y * WIDTH + x;
        relax(i, x, y, 1, 0, 1);
        relax(i, x, y, 0, 1, 1);
        relax(i, x, y, 1, 1, 1.414);
        relax(i, x, y, -1, 1, 1.414);
      }
  }
  return d;
}

/** Rotation matrices from a fixed random sequence. */
function rotations(count) {
  let seed = 20261225;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  return Array.from({ length: count }, () => {
    const [u, v, w] = [random(), random() * 2 * Math.PI, random() * 2 * Math.PI];
    const [x, y, z, s] = [Math.sqrt(1 - u) * Math.sin(v), Math.sqrt(1 - u) * Math.cos(v), Math.sqrt(u) * Math.sin(w), Math.sqrt(u) * Math.cos(w)];
    return [
      1 - 2 * (y * y + z * z), 2 * (x * y - z * s), 2 * (x * z + y * s),
      2 * (x * y + z * s), 1 - 2 * (x * x + z * z), 2 * (y * z - x * s),
      2 * (x * z - y * s), 2 * (y * z + x * s), 1 - 2 * (x * x + y * y),
    ];
  });
}

/**
 * Invents a surface where the source has no data. The large tones continue from the edge and go to the mean.
 * The fine detail comes from other areas of the same map, which the script turns on the sphere.
 */
function fill(pixels, { gap, blank, trim = 6 }) {
  const { channels } = pixels;
  const valid = new Uint8Array(SIZE);
  const without = blank?.(channels);
  for (let i = 0; i < SIZE; i++) {
    const value = Math.max(channels[0][i], channels[1][i], channels[2][i]) * 255;
    valid[i] = value <= gap || without?.[i] ? 0 : 1;
  }
  pixels.missing = 1 - valid.reduce((a, b) => a + b, 0) / SIZE;
  if (pixels.missing === 0) return;
  const distance = distanceToGap(valid);
  const weight = Float32Array.from(distance, (d) => (d > trim ? 1 : 0));
  const alpha = Float32Array.from(distance, (d) => smooth(trim, trim + 60, d));

  let total = 0;
  const mean = [0, 0, 0];
  for (let y = 0; y < HEIGHT; y++) {
    const cos = Math.cos((0.5 - (y + 0.5) / HEIGHT) * Math.PI);
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      if (!weight[i]) continue;
      total += cos;
      for (let c = 0; c < 3; c++) mean[c] += channels[c][i] * cos;
    }
  }

  const fine = channels.map((v) => {
    const low = localMean(v, weight, 48).mean;
    return v.map((value, i) => value - low[i]);
  });
  const coarse = channels.map((v, c) => {
    const near = localMean(v, weight, 40);
    const far = localMean(v, weight, 200);
    return v.map((_, i) => {
      const a = smooth(0.02, 0.4, near.cover[i]);
      const b = smooth(0.0, 0.5, far.cover[i]) * 0.7;
      return near.mean[i] * a + (far.mean[i] * b + (mean[c] / total) * (1 - b)) * (1 - a);
    });
  });

  const turns = rotations(40);
  const sum = [0, 0, 0];
  for (let y = 0; y < HEIGHT; y++) {
    const lat = (0.5 - (y + 0.5) / HEIGHT) * Math.PI;
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      if (alpha[i] >= 1) continue;
      const lon = ((x + 0.5) / WIDTH - 0.5) * 2 * Math.PI;
      const p = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
      let squares = 0;
      let found = 0;
      sum.fill(0);
      for (const m of turns) {
        const qz = m[6] * p[0] + m[7] * p[1] + m[8] * p[2];
        const qx = m[0] * p[0] + m[1] * p[1] + m[2] * p[2];
        const qy = m[3] * p[0] + m[4] * p[1] + m[5] * p[2];
        const sx = Math.floor((Math.atan2(qy, qx) / (2 * Math.PI) + 0.5) * WIDTH) % WIDTH;
        const sy = Math.min(Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, qz))) / Math.PI) * HEIGHT), HEIGHT - 1);
        const j = sy * WIDTH + sx;
        const w = alpha[j] ** 2 * smooth(0.99, 0.9, Math.abs(qz));
        if (w <= 0) continue;
        for (let c = 0; c < 3; c++) sum[c] += fine[c][j] * w;
        squares += w * w;
        found += w;
        if (found >= 2) break;
      }
      const scale = squares > 0 ? 1 / Math.max(Math.sqrt(squares), 0.5) : 0;
      for (let c = 0; c < 3; c++) {
        const made = coarse[c][i] + sum[c] * scale;
        channels[c][i] = Math.min(Math.max(channels[c][i] * alpha[i] + made * (1 - alpha[i]), 0), 1);
      }
    }
  }
}

/** The unmapped area of the Deimos map: a flat light gray in the north. */
function deimosBlank(channels) {
  const [v] = channels;
  const mean = blur(v, 3);
  const square = blur(v.map((value) => value * value), 3);
  return Uint8Array.from(v, (value, i) => (i < SIZE * 0.45 && value > 0.72 && square[i] - mean[i] ** 2 < 2e-4 ? 1 : 0));
}

/** The areas of one constant gray, where a mosaic has no image. */
function flatBlank([v]) {
  const mean = blur(v, 3);
  const square = blur(v.map((value) => value * value), 3);
  return Uint8Array.from(v, (_, i) => (square[i] - mean[i] ** 2 < 4e-6 ? 1 : 0));
}

/** Removes a part of the large brightness variation. The source has steps between its images. */
function level(pixels, amount) {
  for (const v of pixels.channels) {
    const low = blur(v, 120);
    const mean = v.reduce((a, b) => a + b, 0) / SIZE;
    for (let i = 0; i < SIZE; i++) v[i] = Math.min(Math.max(v[i] - (low[i] - mean) * amount, 0), 1);
  }
}

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const smooth = (a, b, v) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Sets the mean color and the mean brightness in linear light.
 */
function paint({ channels }, { color, albedo, local = 0, darkRed = 0, redCap, grayParts }) {
  const lin = channels.map((v) => v.map(linear));
  const mean = [0, 0, 0];
  let area = 0;
  for (let y = 0; y < HEIGHT; y++) {
    const cos = Math.cos((0.5 - (y + 0.5) / HEIGHT) * Math.PI);
    for (let x = 0; x < WIDTH; x++) {
      for (let c = 0; c < 3; c++) mean[c] += lin[c][y * WIDTH + x] * cos;
      area += cos;
    }
  }
  for (let c = 0; c < 3; c++) mean[c] /= area;
  const meanY = luminance(...mean);
  const ratio = color ? [10 ** (0.4 * (color[1] - SUN[1])), 1, 10 ** (-0.4 * (color[0] - SUN[0]))] : mean.map((v) => v / meanY);
  const unit = ratio.map((v) => v / luminance(...ratio));
  const target = Math.min(0.3 * (albedo / 0.12) ** 0.3, 0.45);

  const bytes = Buffer.alloc(SIZE * 3);
  const result = [0, 0, 0];
  for (let y = 0; y < HEIGHT; y++) {
    const lat = (0.5 - (y + 0.5) / HEIGHT) * 180;
    const cos = Math.cos((lat * Math.PI) / 180);
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      const source = [lin[0][i], lin[1][i], lin[2][i]];
      const gray = grayParts && Math.max(channels[0][i], channels[1][i], channels[2][i]) - Math.min(channels[0][i], channels[1][i], channels[2][i]) < 0.008;
      const Y = luminance(...source);
      let bright = (Y / meanY) * target;
      if (bright > 0.6) bright = 0.6 + 0.3 * Math.tanh((bright - 0.6) / 0.3);
      const red = darkRed * smooth(1, 0.45, Y / meanY) - darkRed * 0.15;
      const tint = [1 + red * 0.35, 1 - red * 0.08, 1 - red * 0.45];
      if (redCap) {
        const edge = 68 + 5 * Math.sin((x / WIDTH) * 6 * Math.PI) + 3 * Math.sin((x / WIDTH) * 22 * Math.PI);
        const cap = smooth(edge - 8, edge + 8, lat);
        tint[0] *= 1 + 0.2 * cap;
        tint[1] *= 1 - 0.04 * cap;
        tint[2] *= 1 - 0.25 * cap;
      }
      for (let c = 0; c < 3; c++) {
        const own = Y > 1e-5 && !gray ? source[c] / Y / (mean[c] / meanY) : 1;
        const value = Math.min(Math.max(bright * unit[c] * tint[c] * (1 + local * (own - 1)), 0), 1);
        result[c] += value * cos;
        bytes[i * 3 + c] = Math.round(encode(value) * 255);
      }
    }
  }
  return { bytes, mean: result.map((v) => v / area) };
}
