import { createHash } from 'node:crypto';
import type {
  FrozenSpeech,
  SpeechProvider,
  SpeechRequest,
  VisemeTiming,
  WordTiming,
} from '@video-ai-engine/contracts';
import { AUDIO_SAMPLE_RATE } from '@video-ai-engine/timeline';
import { encodeMonoWav } from './wav.js';

export const MOCK_SPEECH_NORMALIZER_VERSION = '1.0.0-m1';

export interface MockSpeechResult {
  readonly metadata: FrozenSpeech;
  readonly wavBytes: Uint8Array;
}

/**
 * Computes a deterministic SHA-256 cache key for a speech request.
 * Traces to BR-M1-007.
 */
export function computeSpeechCacheKey(
  providerId: string,
  request: SpeechRequest,
  normalizerVersion = MOCK_SPEECH_NORMALIZER_VERSION,
): string {
  const canonical = JSON.stringify({
    lipSync: request.lipSync,
    locale: request.locale,
    normalizerVersion,
    provider: providerId,
    text: request.text,
    voice: request.voice,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function deterministicSeedFromText(text: string): number {
  const digest = createHash('sha256').update(text, 'utf8').digest();
  return digest.readUInt32LE(0);
}

/**
 * Offline deterministic mock speech provider producing 48 kHz mono 16-bit PCM,
 * monotonic word timings, and viseme IDs in 0..21. Zero network access.
 * Traces to BR-M1-007.
 */
export class MockSpeechProvider implements SpeechProvider {
  readonly id = 'mock';

  synthesizeWithAudio(request: SpeechRequest, signal?: AbortSignal): MockSpeechResult {
    if (signal?.aborted) {
      throw new Error('Speech synthesis canceled');
    }

    const tokens = request.text.match(/\S+/gu) ?? [];
    const words: WordTiming[] = [];
    const visemes: VisemeTiming[] = [];

    // 320 ms per word with 60 ms pause; keeps example sentence (~7 words) well under 160 frames (5.33s).
    const wordDurationTicks = 3_200_000;
    const pauseTicks = 600_000;
    let cursorTicks = 0;

    for (let i = 0; i < tokens.length; i++) {
      const text = tokens[i];
      if (text === undefined) continue;
      words.push({
        offsetTicks: cursorTicks,
        durationTicks: wordDurationTicks,
        text,
      });

      if (request.lipSync) {
        const startViseme = ((deterministicSeedFromText(text) + i) % 21) + 1; // 1..21
        const midViseme = ((startViseme + 5) % 21) + 1;
        visemes.push({ offsetTicks: cursorTicks, id: startViseme });
        visemes.push({
          offsetTicks: cursorTicks + Math.floor(wordDurationTicks / 2),
          id: midViseme,
        });
      }

      cursorTicks += wordDurationTicks + pauseTicks;
    }

    if (request.lipSync && tokens.length > 0) {
      visemes.push({ offsetTicks: cursorTicks, id: 0 }); // rest at end
    }

    const totalTicks = Math.max(4_800_000 / 48, cursorTicks);
    const sampleCount = Math.max(1, Math.round((totalTicks * AUDIO_SAMPLE_RATE) / 10_000_000));
    const samples = new Int16Array(sampleCount);

    // Generate soft deterministic speech-like envelope (bounded amplitude, no clipping).
    const baseFreq = 165 + (deterministicSeedFromText(request.voice) % 55);
    for (const w of words) {
      const startSample = Math.round((w.offsetTicks * AUDIO_SAMPLE_RATE) / 10_000_000);
      const durSamples = Math.round((w.durationTicks * AUDIO_SAMPLE_RATE) / 10_000_000);
      const endSample = Math.min(sampleCount, startSample + durSamples);
      for (let s = startSample; s < endSample; s++) {
        const localT = (s - startSample) / Math.max(1, durSamples);
        const envelope = Math.sin(Math.PI * localT);
        const timeSec = s / AUDIO_SAMPLE_RATE;
        const wave =
          0.6 * Math.sin(2 * Math.PI * baseFreq * timeSec) +
          0.3 * Math.sin(2 * Math.PI * baseFreq * 2 * timeSec) +
          0.1 * Math.sin(2 * Math.PI * baseFreq * 3 * timeSec);
        const value = Math.round(wave * envelope * 0.25 * 32767);
        samples[s] = value;
      }
    }

    const wavBytes = encodeMonoWav(samples, AUDIO_SAMPLE_RATE);
    const pcmHash = createHash('sha256').update(wavBytes).digest('hex');

    return {
      metadata: {
        pcmHash,
        sampleRate: 48000,
        channels: 1,
        sampleCount,
        words,
        visemes,
      },
      wavBytes,
    };
  }

  synthesize(request: SpeechRequest, signal: AbortSignal): Promise<FrozenSpeech> {
    try {
      const res = this.synthesizeWithAudio(request, signal);
      return Promise.resolve(res.metadata);
    } catch (err: unknown) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }
}
