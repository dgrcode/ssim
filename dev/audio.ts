import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { createAudioModule } from '../src/audio';
import { fetchSteps } from '../src/audio/footsteps';
import { computeMix, type MixInput } from '../src/audio/mix';
import { Synth } from '../src/audio/synth';
import { fetchVoice } from '../src/audio/voice';
import { createBus } from '../src/core/bus';
import { createInput, createState } from '../src/core/state';
import type { GameContext, GamePhase, StepSurface, ViewMode } from '../src/core/types';

const state = createState(0);
const ctx = {
  state, input: createInput(), bus: createBus(), scene: new Scene(), camera: new PerspectiveCamera(), cameraPosition: new Vector3(),
  ui: document.getElementById('ui')!, quality: 'high', toRender: (w: Vector3, o: Vector3) => o.copy(w),
} as unknown as GameContext;
const module = createAudioModule();
void module.init(ctx);

const controls = document.getElementById('controls')!;
const out = document.getElementById('out')!;

function control<T extends string>(label: string, values: T[], set: (v: T) => void) {
  const wrap = document.createElement('label');
  const select = document.createElement('select');
  for (const value of values) select.add(new Option(value, value));
  select.onchange = () => set(select.value as T);
  wrap.append(`${label} `, select);
  controls.append(wrap);
}

control<GamePhase>('phase', ['crew', 'boarding', 'launchpad', 'ascent', 'space', 'landing', 'landed', 'surface'], (v) => (state.phase = v));
control<ViewMode>('view', ['third-person', 'first-person', 'cinematic'], (v) => (state.view = v));
control('density', ['1.225', '0.3', '0.02', '0'], (v) => (state.environment.density = Number(v)));
control('speed m/s', ['0', '100', '300', '2000'], (v) => (state.environment.speed = Number(v)));
control('throttle', ['0', '0.3', '1'], (v) => (state.ship.throttle = Number(v)));
control('camera distance m', ['50', '300', '2000'], (v) => ctx.cameraPosition.set(Number(v), 0, 0));

const events = document.getElementById('events')!;
function button(label: string, run: () => void) {
  const element = document.createElement('button');
  element.textContent = label;
  element.onclick = run;
  events.append(element);
}
const recordings = fetchSteps();
const voice = fetchVoice();
const footstep = (surface: StepSurface) => ({ surface, distance: 0, height: 1.8, pan: 0 });
let synth: Synth | null = null;
const live = () => (synth ??= new Synth(new AudioContext(), recordings, voice));
button('countdown', () => live().countdown(5));
button('ignition', () => live().ignition(1));
button('separation', () => live().separation(1));
button('thump', () => live().thump(1));
button('step grass', () => live().step(footstep('grass'), 1));
button('step regolith', () => live().step(footstep('regolith'), 1));
button('step metal', () => live().step(footstep('metal'), 1));
button('alert warning', () => live().alert(1));
button('alert critical', () => live().alert(2));
button('alert failure', () => live().alert(3));
button('click', () => live().click());
button('chime', () => live().chime());

let last = performance.now();
function frame(now: number) {
  module.update(ctx, { real: Math.min(0.1, (now - last) / 1000), game: 0 });
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/** Renders one scenario without speakers and returns its peak and average level. */
async function measure(run: (s: Synth) => void) {
  const offline = new OfflineAudioContext(1, 44100 * 4, 44100);
  const s = new Synth(offline, recordings, voice);
  await s.ready;
  run(s);
  const data = (await offline.startRendering()).getChannelData(0);
  let peak = 0;
  let sum = 0;
  for (const v of data) {
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  return `peak ${peak.toFixed(3)}  rms ${Math.sqrt(sum / data.length).toFixed(4)}`;
}

const mixOf = (input: Partial<MixInput>) => computeMix({ phase: 'ascent', view: 'third-person', density: 1.225, speed: 0, throttle: 0, distance: 100, fastTravel: 0, quad: null, jets: 0, ...input });
const scenarios: Record<string, (s: Synth) => void> = {
  'engine outside': (s) => s.apply(mixOf({ throttle: 1 })),
  'engine cabin vacuum': (s) => s.apply(mixOf({ throttle: 1, view: 'first-person', density: 0 })),
  'engine outside vacuum': (s) => s.apply(mixOf({ throttle: 1, density: 0 })),
  'cabin idle': (s) => s.apply(mixOf({ phase: 'space', view: 'first-person', density: 0 })),
  'max wind': (s) => s.apply(mixOf({ density: 0.5, speed: 500 })),
  'helmet breathing': (s) => s.apply(mixOf({ phase: 'surface', view: 'first-person', density: 0 })),
  music: (s) => s.apply(mixOf({ phase: 'crew' })),
  countdown: (s) => s.countdown(3),
  ignition: (s) => s.ignition(1),
  separation: (s) => s.separation(1),
  thump: (s) => s.thump(1),
  'step grass': (s) => s.step(footstep('grass'), 1),
  'step regolith': (s) => s.step(footstep('regolith'), 1),
  'step metal': (s) => s.step(footstep('metal'), 1),
  alert: (s) => s.alert(3),
  click: (s) => s.click(),
  'everything at once': (s) => {
    s.apply(mixOf({ throttle: 1, density: 0.5, speed: 500, distance: 0 }));
    s.ignition(1);
    s.separation(1);
    s.thump(1);
    s.alert(3);
  },
};

async function report() {
  const lines: string[] = [];
  for (const [name, run] of Object.entries(scenarios)) lines.push(`${name.padEnd(24)} ${await measure(run)}`);
  out.textContent = lines.join('\n');
  return out.textContent;
}
button('measure levels', () => void report());
Object.assign(window, { game: ctx, report });
