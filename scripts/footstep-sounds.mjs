// Usage: node scripts/footstep-sounds.mjs <directory with the two extracted packs>
// Mixes the recorded footsteps (see CREDITS.md) into the files in public/sounds. It needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RATE = 44100;
const VARIANTS = 8;
const source = resolve(process.argv[2] ?? '.');
const target = resolve(import.meta.dirname, '../public/sounds');
mkdirSync(target, { recursive: true });

/** Decodes a file to mono, and removes the silence before the first contact. */
function load(path, { low = 20, high = 16000, speed = 1 } = {}) {
  const filter = `asetrate=${Math.round(RATE * speed)},aresample=${RATE},highpass=f=${low},lowpass=f=${high}`;
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', join(source, path), '-ac', '1', '-af', `aresample=${RATE},${filter}`, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const samples = new Float32Array(new Uint8Array(bytes).buffer);
  const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const start = Math.max(0, samples.findIndex((v) => Math.abs(v) > peak * 0.08) - 40);
  return samples.subarray(start).map((v, i) => (v / peak) * Math.min(1, i / 40));
}

function save(name, seconds, layers) {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (const { sound, at = 0, level } of layers) {
    const offset = Math.round(at * RATE);
    const fade = Math.min(sound.length, Math.round(0.03 * RATE));
    for (let i = 0; i < sound.length && i + offset < out.length; i++) out[i + offset] += sound[i] * level * Math.min(1, (sound.length - 1 - i) / fade);
  }
  const loud = Math.sqrt(out.subarray(0, RATE * 0.15).reduce((sum, v) => sum + v * v, 0) / (RATE * 0.15));
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const gain = Math.min(0.2 / loud, 0.97 / peak);
  const data = Buffer.alloc(44 + out.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + out.length * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(out.length * 2, 40);
  const fade = RATE * 0.04;
  out.forEach((v, i) => data.writeInt16LE(Math.round(v * gain * Math.min(1, (out.length - 1 - i) / fade) * 32767), 44 + i * 2));
  writeFileSync(join(target, `${name}.wav`), data);
}

const surface = (kind, i, options) => load(`footsteps/${kind}/${i}.ogg`, options);
const SAND = ['L1', 'R1', 'L2', 'R2', 'L3', 'R3'];

for (let i = 0; i < VARIANTS; i++) {
  save(`step-metal-${i}`, 0.45, [
    { sound: surface('boots', i, { speed: 0.96 }), level: 0.8 },
    { sound: surface('metal', i, { high: 4500 }), level: 0.5 },
    { sound: surface('boots', (i + 4) % 9, { speed: 1.08 }), at: 0.085 + (i % 3) * 0.008, level: 0.3 },
    { sound: surface('metal', (i + 3) % 8, { high: 3000, speed: 1.06 }), at: 0.085 + (i % 3) * 0.008, level: 0.15 },
  ]);
  save(`step-grass-${i}`, 0.42, [
    { sound: surface('grass', i, { low: 60 }), level: 0.45 },
    { sound: load(`Fantozzi-footsteps/flac/Fantozzi-Sand${SAND[i % 6]}.flac`, { high: 6000, speed: i < 6 ? 1 : 0.92 }), level: 0.5 },
  ]);
  save(`step-regolith-${i}`, 0.36, [
    { sound: surface('grass', i, { low: 50 }), level: 0.4 },
    { sound: surface('gravel', i, { high: 1500, speed: 0.85 }), level: 0.5 },
  ]);
}
