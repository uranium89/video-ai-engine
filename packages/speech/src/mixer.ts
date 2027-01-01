import { AUDIO_SAMPLE_RATE } from '@video-ai-engine/timeline';
import type { PlacedAudioClip } from './wav.js';

export type LimiterMode = 'hard-clamp' | 'soft-tanh';

export interface TimelineClip extends PlacedAudioClip {
  readonly lengthSamples?: number;
  readonly offsetSamples?: number;
  readonly envelope?: (sample: number) => number;
}

export interface MixOptions {
  readonly channels?: 1 | 2;
  readonly masterGain?: number;
  readonly limiter?: LimiterMode;
  readonly failOnClip?: boolean;
  readonly failOnTruncate?: boolean;
}

export interface MixStats {
  readonly totalSamples: number;
  readonly channels: 1 | 2;
  readonly sampleRate: 48000;
  readonly clipCount: number;
  readonly peakLinear: number;
  readonly peakDbfs: number;
  readonly clippedSamples: number;
  readonly truncatedSamples: number;
}

export interface MixResult {
  readonly wavBytes: Uint8Array;
  readonly stats: MixStats;
}

function applySoftTanhLimiter(value: number): number {
  const abs = Math.abs(value);
  const threshold = 0.95;
  if (abs <= threshold) return value;
  const sign = value < 0 ? -1 : 1;
  const knee = 1 - threshold;
  const excess = (abs - threshold) / knee;
  return sign * (threshold + knee * Math.tanh(excess));
}

function encodeInterleavedPcmWav(
  samples: Float32Array,
  totalSamples: number,
  channels: 1 | 2,
  limiter: LimiterMode,
): Uint8Array {
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataBytes = totalSamples * channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(AUDIO_SAMPLE_RATE, 24);
  buf.writeUInt32LE(AUDIO_SAMPLE_RATE * channels * bytesPerSample, 28);
  buf.writeUInt16LE(channels * bytesPerSample, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < totalSamples; i++) {
    const raw = samples[i] ?? 0;
    const limited =
      limiter === 'soft-tanh' ? applySoftTanhLimiter(raw) : Math.max(-1, Math.min(1, raw));
    const pcm = Math.round(Math.max(-1, Math.min(1, limited)) * 32767);
    const frameOffset = 44 + i * channels * bytesPerSample;
    buf.writeInt16LE(pcm, frameOffset);
    if (channels === 2) {
      buf.writeInt16LE(pcm, frameOffset + 2);
    }
  }
  return buf;
}

/**
 * Mixes 48 kHz mono PCM clips in float32, applies fixed master gain and limiter policy,
 * silence-pads to exact `totalSamples`, and reports peak/clip/truncation statistics.
 * Traces to BR-M3-006.
 */
export function mixAudioTimeline(
  clips: readonly TimelineClip[],
  totalSamples: number,
  options: MixOptions = {},
): MixResult {
  if (!Number.isSafeInteger(totalSamples) || totalSamples < 0) {
    throw new RangeError(`totalSamples must be a non-negative safe integer, got ${totalSamples}`);
  }
  const channels: 1 | 2 = options.channels ?? 2;
  const masterGain = options.masterGain ?? 1.0;
  const limiter: LimiterMode = options.limiter ?? 'hard-clamp';

  if (!Number.isFinite(masterGain) || masterGain < 0) {
    throw new RangeError(`masterGain must be a finite non-negative number, got ${masterGain}`);
  }

  const mix = new Float32Array(totalSamples);
  let truncatedSamples = 0;

  for (const clip of clips) {
    const clipGain = clip.gain ?? 1.0;
    if (!Number.isFinite(clipGain) || clipGain < 0) {
      throw new RangeError(`clip gain must be a finite non-negative number, got ${clipGain}`);
    }
    const start = Math.floor(clip.startSample);
    const totalGain = clipGain * masterGain;

    const length = clip.lengthSamples ?? clip.samples.length;
    const offset = clip.offsetSamples ?? 0;
    for (let i = 0; i < length; i++) {
      const dst = start + i;
      if (dst < 0 || dst >= totalSamples) {
        truncatedSamples++;
        continue;
      }
      const sampleVal = (clip.samples[(offset + i) % clip.samples.length] ?? 0) / 32768;
      mix[dst] = (mix[dst] ?? 0) + sampleVal * totalGain * (clip.envelope?.(i) ?? 1);
    }
  }

  let peakLinear = 0;
  let clippedSamples = 0;
  for (let i = 0; i < totalSamples; i++) {
    const abs = Math.abs(mix[i] ?? 0);
    if (abs > peakLinear) peakLinear = abs;
    if (abs > 1.0) clippedSamples++;
  }

  if (options.failOnTruncate && truncatedSamples > 0) {
    throw new Error(
      `Audio mix truncated ${truncatedSamples} sample(s) outside timeline length ${totalSamples}.`,
    );
  }
  if (options.failOnClip && clippedSamples > 0) {
    throw new Error(
      `Audio mix clipped ${clippedSamples} sample(s) (peakLinear=${peakLinear.toFixed(4)}).`,
    );
  }

  const peakDbfs = peakLinear > 0 ? 20 * Math.log10(peakLinear) : -Infinity;
  const wavBytes = encodeInterleavedPcmWav(mix, totalSamples, channels, limiter);

  return {
    wavBytes,
    stats: {
      totalSamples,
      channels,
      sampleRate: AUDIO_SAMPLE_RATE,
      clipCount: clips.length,
      peakLinear,
      peakDbfs,
      clippedSamples,
      truncatedSamples,
    },
  };
}
