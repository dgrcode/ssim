// Usage: node scripts/space-textures.mjs <directory with the downloaded source images>
// Converts the source images (see CREDITS.md) to the files in public/textures. It needs ImageMagick.
// The directory can hold one group of sources only: the Solar System Scope images, or the images of the moons and Pluto.
// More arguments limit the moon maps to these body ids.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { moonTextures } from './moon-textures.mjs';

const source = resolve(process.argv[2] ?? '.');
const target = resolve(import.meta.dirname, '../public/textures');
const src = (name) => join(source, name);
const magick = (...args) => execFileSync('magick', args, { maxBuffer: 1 << 30 });

function image(from, name, width, quality, extra = []) {
  magick(src(from), '-resize', `${width}x${width / 2}!`, ...extra, '-strip', '-quality', String(quality), join(target, name));
}

moonTextures(source, target, process.argv.length > 3 ? process.argv.slice(3) : undefined);
if (!existsSync(src('8k_earth_daymap.jpg'))) process.exit(0);

for (const [size, width] of [['8k', 8192], ['2k', 2048]]) {
  image('8k_earth_daymap.jpg', `${size}_earth_day.jpg`, width, 86);
  image('8k_earth_nightmap.jpg', `${size}_earth_night.jpg`, width, 84);
  image('8k_earth_clouds.jpg', `${size}_earth_clouds.jpg`, width, 80, ['-colorspace', 'Gray']);
  image('8k_moon.jpg', `${size}_moon.jpg`, width, 82);
  image('8k_mercury.jpg', `${size}_mercury.jpg`, width, 82);
  image('8k_mars.jpg', `${size}_mars.jpg`, width, 82);
  // The source of the Venus clouds is only 4096 px wide, so the large file has that width.
  image('4k_venus_atmosphere.jpg', `${size}_venus.jpg`, Math.min(width, 4096), 88);
  image('8k_stars_milky_way.jpg', `${size}_stars.jpg`, width, 90);
}
for (const [size, width] of [['8k', 4096], ['2k', 2048]]) {
  image('8k_earth_normal_map.tif', `${size}_earth_normal.jpg`, width, 90);
  image('8k_earth_specular_map.tif', `${size}_earth_water.jpg`, width, 85, ['-colorspace', 'Gray']);
  moonNormals(`${size}_moon_normal.jpg`, width);
}
image('2k_sun.jpg', '2k_sun.jpg', 2048, 90);
// The sources of Jupiter and Saturn have a width of 4096 px, although their name says 8k.
for (const name of ['jupiter', 'saturn']) {
  image(`8k_${name}.jpg`, `8k_${name}.jpg`, 4096, 88);
  image(`8k_${name}.jpg`, `2k_${name}.jpg`, 2048, 88);
}
for (const name of ['uranus', 'neptune']) image(`2k_${name}.jpg`, `2k_${name}.jpg`, 2048, 92);
// The ring map is the same in each row. The width goes from 74,500 km to 140,200 km from the center of Saturn.
magick(src('8k_saturn_ring_alpha.png'), '-resize', '4096x8!', '-strip', join(target, '4k_saturn_ring.png'));

/** Makes a tangent space normal map (red east, green north) from the LOLA heights in half meters. */
function moonNormals(name, width) {
  const height = width / 2;
  const raw = join(source, 'moon-height.gray');
  magick(src('ldem16.tif'), '-resize', `${width}x${height}!`, '-depth', '16', '-endian', 'LSB', `gray:${raw}`);
  const bytes = readFileSync(raw);
  const h = new Uint16Array(bytes.buffer, bytes.byteOffset, width * height);
  const out = Buffer.alloc(width * height * 3);
  const step = (Math.PI * 1737400) / height;
  const relief = 1.3;
  for (let y = 0; y < height; y++) {
    const cos = Math.max(Math.cos((0.5 - (y + 0.5) / height) * Math.PI), 0.08);
    for (let x = 0; x < width; x++) {
      const at = (i, j) => h[Math.min(Math.max(j, 0), height - 1) * width + ((i + width) % width)] * 0.5;
      const east = ((at(x + 1, y) - at(x - 1, y)) / (2 * step * cos)) * relief;
      const north = ((at(x, y - 1) - at(x, y + 1)) / (2 * step)) * relief;
      const length = Math.hypot(east, north, 1);
      const o = (y * width + x) * 3;
      out[o] = Math.round((-east / length) * 127.5 + 127.5);
      out[o + 1] = Math.round((-north / length) * 127.5 + 127.5);
      out[o + 2] = Math.round((1 / length) * 127.5 + 127.5);
    }
  }
  const rgb = join(source, 'moon-normal.rgb');
  writeFileSync(rgb, out);
  magick('-size', `${width}x${height}`, '-depth', '8', `rgb:${rgb}`, '-strip', '-quality', '90', join(target, name));
  rmSync(raw);
  rmSync(rgb);
}
