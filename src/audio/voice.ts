export const VOICE_LINES = ['countdown', 'liftoff'] as const;
export type VoiceLine = (typeof VOICE_LINES)[number];

/** The encoded recording of each line. A recording that does not load is absent. */
export type VoiceFiles = Partial<Record<VoiceLine, ArrayBuffer>>;

/** The time in s from the start of the countdown recording to the word "zero". */
export const COUNTDOWN_LENGTH = 10;

/** Loads the voice of the launch. See `scripts/countdown-sounds.mjs` for its source. */
export async function fetchVoice(): Promise<VoiceFiles> {
  const files: VoiceFiles = {};
  await Promise.allSettled(VOICE_LINES.map(async (line) => {
    const response = await fetch(`${import.meta.env.BASE_URL}sounds/${line}.mp3`);
    if (response.ok) files[line] = await response.arrayBuffer();
  }));
  return files;
}
