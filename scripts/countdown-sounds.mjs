// Usage: node scripts/countdown-sounds.mjs
// Cuts the voice of the Apollo 11 launch commentary (see CREDITS.md) into the files in public/sounds. It needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const NAME = 'KSC-19690716-MH-NAS01-0001-Apollo_11_Launch_President_Johnson_Jack_King_Narration_Press_Site-B_1372';
const source = process.argv[2] ?? `https://images-assets.nasa.gov/video/${NAME}/${NAME}~mobile.mp4`;
const target = resolve(import.meta.dirname, '../public/sounds');
const TONE = 'highpass=f=130,lowpass=f=5200,afftdn=nr=10';

/** Joins the parts of the source, with their start and end in s, into one file. */
function cut(name, parts) {
  const start = parts[0][0] - 1;
  const trims = parts.map(([from, to], i) => `[0:a]atrim=${from - start}:${to - start},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${to - from - 0.06}:d=0.06[p${i}]`);
  const joined = `${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length}:v=0:a=1,${TONE},loudnorm=I=-16:TP=-1.5:LRA=7[out]`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-t', String(parts.at(-1)[1] - start + 1), '-i', source, '-filter_complex', [...trims, joined].join(';'),
    '-map', '[out]', '-map_metadata', '-1', '-ac', '1', '-ar', '24000', '-b:a', '64k', `${target}/${name}.mp3`]);
}

// "Ten, nine, ignition sequence start, six, five, four, three, two, one, zero". The word "zero" starts 10 s after the start of the file.
cut('countdown', [[3381.6, 3385.6], [3386.05, 3392.68]]);
// "All engine running. Liftoff, we have a liftoff".
cut('liftoff', [[3392.7, 3396.88]]);
