import type { Footstep, StepSurface } from '../core/types';
import { STEP_SURFACES, stepTone, type StepFiles } from './footsteps';
import type { Mix } from './mix';
import { VOICE_LINES, type VoiceFiles, type VoiceLine } from './voice';

const MASTER = 0.55;
const VOICE_LEVEL = 1.5;
/** The largest difference in s between the voice and the clock. */
const VOICE_DRIFT = 0.25;
const STEP_LEVEL: Record<StepSurface, number> = { grass: 0.4, regolith: 0.65, metal: 1.1 };

interface Voice {
  gain: GainNode;
  filter: BiquadFilterNode;
}

function noiseBuffer(context: BaseAudioContext, kind: 'white' | 'pink' | 'brown' | 'crackle'): AudioBuffer {
  const length = context.sampleRate * 4;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let low = 0;
  let mid = 0;
  let burst = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === 'white') data[i] = white * 0.5;
    else if (kind === 'brown') {
      low = (low + 0.02 * white) / 1.02;
      data[i] = low * 3.2;
    } else if (kind === 'pink') {
      low = 0.997 * low + 0.03 * white;
      mid = 0.96 * mid + 0.1 * white;
      data[i] = (low + mid + white * 0.1) * 0.35;
    } else {
      if (Math.random() < 0.0009) burst = 0.4 + Math.random() * 0.6;
      burst *= 0.993;
      data[i] = white * burst;
    }
  }
  return buffer;
}

/** All sounds. The footsteps and the voice are recordings. The other sounds are made with oscillators and noise. It works with a live or an offline context. */
export class Synth {
  private master: GainNode;
  private buffers: Record<'white' | 'pink' | 'brown' | 'crackle', AudioBuffer>;
  private steps: Record<StepSurface, AudioBuffer[]> = { grass: [], regolith: [], metal: [] };
  /** Settles when the recordings are ready to play. */
  readonly ready: Promise<unknown>;
  private lastStep = 0;
  private engine: Voice;
  private sub: GainNode;
  private crackle: Voice;
  private wind: Voice;
  private hum: Voice;
  private motor: { gain: GainNode; tones: { oscillator: OscillatorNode; ratio: number }[] };
  private music: GainNode;
  private muffle: BiquadFilterNode;
  private nextChord = 0;
  private chord = 0;
  private nextBreath = 0;
  private inhale = true;
  private mix: Mix | null = null;
  private muted = false;
  private readonly lines: Partial<Record<VoiceLine, AudioBuffer>> = {};
  /** `start` is the context time of the start of the recording. */
  private voice: { line: VoiceLine; source: AudioBufferSourceNode; start: number; length: number } | null = null;

  constructor(readonly context: BaseAudioContext, recordings: Promise<StepFiles>, voice: Promise<VoiceFiles>) {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.005;
    limiter.release.value = 0.25;
    this.master = context.createGain();
    this.master.gain.value = MASTER;
    this.master.connect(limiter).connect(context.destination);
    /** Object sounds go through this filter, so that they are muffled in the ship and in the helmet. */
    this.muffle = context.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 12000;
    this.muffle.connect(this.master);
    this.buffers = { white: noiseBuffer(context, 'white'), pink: noiseBuffer(context, 'pink'), brown: noiseBuffer(context, 'brown'), crackle: noiseBuffer(context, 'crackle') };

    this.ready = Promise.all([this.decode(recordings), this.decodeVoice(voice)]);

    this.engine = this.loop('brown', 'lowpass', 200, 0.7);
    this.crackle = this.loop('crackle', 'bandpass', 1100, 0.6);
    this.wind = this.loop('pink', 'lowpass', 600, 0.5);
    this.hum = this.loop('brown', 'lowpass', 180, 0.5);
    this.sub = context.createGain();
    this.sub.gain.value = 0;
    for (const [frequency, level] of [[38, 0.7], [57, 0.35]] as const) this.drone(frequency, 'sine', level, this.sub);
    this.sub.connect(this.master);
    for (const [frequency, level] of [[92, 0.22], [138.5, 0.08], [277, 0.025]] as const) this.drone(frequency, 'sine', level, this.hum.gain);
    const motorFilter = context.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 620;
    this.motor = { gain: context.createGain(), tones: [] };
    this.motor.gain.gain.value = 0;
    motorFilter.connect(this.motor.gain).connect(this.master);
    for (const [ratio, type, level] of [[1, 'triangle', 0.5], [2.01, 'sawtooth', 0.12], [5.98, 'sine', 0.1]] as const) {
      this.motor.tones.push({ ratio, oscillator: this.drone(60 * ratio, type, level, motorFilter) });
    }
    this.music = context.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);

    const gust = context.createOscillator();
    const depth = context.createGain();
    gust.frequency.value = 0.13;
    depth.gain.value = 160;
    gust.connect(depth).connect(this.wind.filter.frequency);
    gust.start();
  }

  private async decode(recordings: Promise<StepFiles>) {
    const files = await recordings;
    await Promise.all(STEP_SURFACES.map(async (surface) => {
      this.steps[surface] = await Promise.all(files[surface].map((file) => this.context.decodeAudioData(file.slice(0))));
    }));
  }

  private async decodeVoice(recordings: Promise<VoiceFiles>) {
    const files = await recordings;
    await Promise.all(VOICE_LINES.map(async (line) => {
      const file = files[line];
      if (file) this.lines[line] = await this.context.decodeAudioData(file.slice(0));
    }));
  }

  private source(kind: keyof Synth['buffers']) {
    const source = this.context.createBufferSource();
    source.buffer = this.buffers[kind];
    source.loop = true;
    return source;
  }

  private loop(kind: keyof Synth['buffers'], type: BiquadFilterType, frequency: number, q: number): Voice {
    const source = this.source(kind);
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return { gain, filter };
  }

  private drone(frequency: number, type: OscillatorType, level: number, to: AudioNode) {
    const oscillator = this.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    const gain = this.context.createGain();
    gain.gain.value = level;
    oscillator.connect(gain).connect(to);
    oscillator.start();
    return oscillator;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.context.currentTime, 0.05);
  }

  /** Moves the continuous sounds to `mix`, and schedules music and breathing. Call it often. */
  apply(mix: Mix) {
    this.mix = mix;
    const now = this.context.currentTime;
    const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.18);
    set(this.engine.gain.gain, mix.engine * 0.75);
    set(this.engine.filter.frequency, mix.engineTone);
    set(this.sub.gain, mix.engine * 0.22);
    set(this.crackle.gain.gain, mix.crackle * 0.3);
    set(this.wind.gain.gain, mix.wind * 0.6);
    set(this.wind.filter.frequency, mix.windTone);
    set(this.hum.gain.gain, mix.hum * 0.22);
    set(this.motor.gain.gain, mix.motor * 0.2);
    for (const { oscillator, ratio } of this.motor.tones) set(oscillator.frequency, mix.motorTone * ratio);
    set(this.music.gain, mix.music);
    set(this.muffle.frequency, mix.ear === 'outside' ? 12000 : mix.ear === 'cabin' ? 600 : 900);
    this.schedule(now + 0.6);
  }

  /** Schedules the music and the breathing up to the time `until` of the context. */
  schedule(until: number) {
    const { mix } = this;
    if (!mix || this.muted) return;
    const now = this.context.currentTime;
    if (mix.music > 0) {
      this.nextChord = Math.max(this.nextChord, now + 0.05);
      while (this.nextChord < until) {
        this.playChord(this.nextChord);
        this.nextChord += 5.2;
      }
    }
    if (mix.breathing > 0) {
      this.nextBreath = Math.max(this.nextBreath, now + 0.05);
      while (this.nextBreath < until) {
        const length = this.inhale ? 1.4 : 1.7;
        this.burst({ at: this.nextBreath, length, attack: length * 0.45, level: (this.inhale ? 0.13 : 0.1) * mix.breathing, type: 'bandpass', from: this.inhale ? 500 : 900, to: this.inhale ? 950 : 350, q: 1.1, into: this.master });
        this.nextBreath += length + (this.inhale ? 0.15 : 0.7);
        this.inhale = !this.inhale;
      }
    }
  }

  private playChord(at: number) {
    const chords = [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 64]];
    const notes = chords[this.chord++ % chords.length]!;
    const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
    for (const note of notes) this.note(hz(note), at, 6.4, 0.035, 'triangle', 1.8, this.music);
    const scale = [72, 74, 76, 79, 81, 84];
    for (let i = 0; i < 3; i++) this.note(hz(scale[Math.floor(Math.random() * scale.length)]!), at + 0.6 + i * 1.3 + Math.random() * 0.4, 1.8, 0.035, 'sine', 0.02, this.music);
  }

  private note(frequency: number, at: number, length: number, level: number, type: OscillatorType = 'sine', attack = 0.012, to: AudioNode = this.master) {
    const oscillator = this.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain).connect(to);
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
    return oscillator;
  }

  private burst(o: { at: number; length: number; attack: number; level: number; type: BiquadFilterType; from: number; to: number; q: number; into?: AudioNode }) {
    const source = this.source('white');
    const filter = this.context.createBiquadFilter();
    filter.type = o.type;
    filter.Q.value = o.q;
    filter.frequency.setValueAtTime(o.from, o.at);
    filter.frequency.exponentialRampToValueAtTime(o.to, o.at + o.length);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, o.at);
    gain.gain.linearRampToValueAtTime(o.level, o.at + o.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, o.at + o.length);
    source.connect(filter).connect(gain).connect(o.into ?? this.muffle);
    source.start(o.at, Math.random() * 3);
    source.stop(o.at + o.length + 0.05);
  }

  private thud(at: number, from: number, to: number, length: number, level: number) {
    const oscillator = this.note(from, at, length, level, 'sine', 0.008, this.muffle);
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  }

  /** True when the recording of the line can play. */
  canSay(line: VoiceLine): boolean {
    return this.lines[line] !== undefined;
  }

  /**
   * Plays a line from `position` in s. A call while the same line plays changes nothing, unless the line is
   * more than `VOICE_DRIFT` away from `position`. A different line starts when the present line ends.
   */
  say(line: VoiceLine, position = 0) {
    const buffer = this.lines[line];
    if (!buffer || position >= buffer.duration || this.context.state === 'suspended') return;
    const now = this.context.currentTime;
    const same = this.voice?.line === line;
    if (same && Math.abs(now - this.voice!.start - position) < VOICE_DRIFT) return;
    if (same) this.hush();
    const at = Math.max(now, this.voice ? this.voice.start + this.voice.length : now);
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    gain.gain.value = VOICE_LEVEL;
    source.connect(gain).connect(this.master);
    source.start(at, Math.max(0, position));
    this.voice = { line, source, start: at - Math.max(0, position), length: buffer.duration };
  }

  hush() {
    this.voice?.source.stop();
    this.voice = null;
  }

  countdown(secondsLeft: number) {
    const at = this.context.currentTime;
    if (secondsLeft > 0) this.note(secondsLeft <= 3 ? 880 : 660, at, 0.25, 0.28);
    else this.note(1320, at, 0.7, 0.3);
  }

  ignition(level: number) {
    if (level <= 0.01) return;
    const at = this.context.currentTime;
    this.burst({ at, length: 2.6, attack: 0.5, level: 0.45 * level, type: 'lowpass', from: 120, to: 1400, q: 0.7 });
    this.thud(at + 0.1, 70, 30, 1.6, 0.35 * level);
  }

  separation(level: number) {
    if (level <= 0.01) return;
    const at = this.context.currentTime;
    this.thud(at, 140, 45, 0.5, 0.5 * level);
    this.burst({ at, length: 0.18, attack: 0.004, level: 0.45 * level, type: 'bandpass', from: 2400, to: 700, q: 1 });
    this.burst({ at: at + 0.1, length: 1.1, attack: 0.05, level: 0.18 * level, type: 'highpass', from: 1800, to: 3500, q: 0.7 });
  }

  thump(level: number) {
    if (level <= 0.01) return;
    const at = this.context.currentTime;
    this.thud(at, 90, 32, 0.8, 0.55 * level);
    this.burst({ at, length: 0.9, attack: 0.02, level: 0.3 * level, type: 'lowpass', from: 700, to: 90, q: 0.5 });
  }

  step(footstep: Footstep, level: number) {
    const variants = this.steps[footstep.surface];
    const tone = stepTone(footstep);
    if (!variants.length || level * tone.level <= 0.01) return;
    this.lastStep = (this.lastStep + 1 + Math.floor(Math.random() * (variants.length - 1))) % variants.length;
    const source = this.context.createBufferSource();
    source.buffer = variants[this.lastStep]!;
    source.playbackRate.value = tone.speed * (0.96 + Math.random() * 0.08);
    const gain = this.context.createGain();
    gain.gain.value = STEP_LEVEL[footstep.surface] * level * tone.level * (0.85 + Math.random() * 0.25);
    const pan = this.context.createStereoPanner();
    pan.pan.value = Math.min(1, Math.max(-1, footstep.pan));
    source.connect(gain).connect(pan).connect(this.muffle);
    source.start();
  }

  alert(rank: number) {
    const at = this.context.currentTime;
    const notes = rank === 1 ? [587, 740] : rank === 2 ? [740, 587, 740] : [784, 622, 784, 622];
    notes.forEach((frequency, i) => this.note(frequency, at + i * 0.2, 0.3, 0.11, 'triangle', 0.02));
  }

  click() {
    this.note(920, this.context.currentTime, 0.07, 0.15, 'triangle', 0.003);
    this.note(1380, this.context.currentTime + 0.025, 0.07, 0.05, 'sine', 0.003);
  }

  chime() {
    const at = this.context.currentTime;
    [523, 659, 784, 1047].forEach((frequency, i) => this.note(frequency, at + i * 0.13, 0.9, 0.09, 'triangle', 0.01));
  }
}
