import { AUDIO_SAMPLE_RATE } from '@video-ai-engine/timeline';

export interface PlacedAudioClip {
  readonly startSample: number;
  readonly samples: Int16Array; // 48 kHz mono 16-bit PCM
  readonly gain?: number;
}

/**
 * Encodes 48 kHz mono 16-bit PCM samples into a RIFF WAVE byte array.
 */
export function encodeMonoWav(samples: Int16Array, sampleRate = AUDIO_SAMPLE_RATE): Uint8Array {
  const channels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataBytes = samples.length * channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buf.writeUInt16LE(channels * bytesPerSample, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i] ?? 0, 44 + i * 2);
  }
  return buf;
}

/**
 * Decodes a 16-bit mono PCM WAV buffer.
 */
export function decodeMonoWav(wavBytes: Uint8Array): {
  readonly sampleRate: number;
  readonly channels: number;
  readonly samples: Int16Array;
} {
  const buf = Buffer.from(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  if (buf.byteLength < 44) {
    throw new Error('WAV buffer too short (< 44 bytes)');
  }
  const riff = buf.toString('ascii', 0, 4);
  const wave = buf.toString('ascii', 8, 12);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid WAV header');
  }
  const format = buf.readUInt16LE(20);
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  if (format !== 1 || bitsPerSample !== 16 || channels !== 1) {
    throw new Error(
      `Expected PCM 16-bit mono WAV, got format=${format} bits=${bitsPerSample} ch=${channels}`,
    );
  }
  const dataBytes = buf.readUInt32LE(40);
  if (44 + dataBytes > buf.byteLength) {
    throw new Error('WAV data chunk truncated');
  }
  const count = Math.floor(dataBytes / 2);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = buf.readInt16LE(44 + i * 2);
  }
  return { sampleRate, channels, samples };
}

/**
 * Accumulates mono clips in float32, applies fixed hard-limiter clamping [-1, 1],
 * silence-pads to exact `totalSamples`, and outputs 48 kHz stereo 16-bit WAV.
 * Traces to BR-M1-007 and BR-M1-008.
 */
export function mixMonoToStereoWav(
  clips: readonly PlacedAudioClip[],
  totalSamples: number,
): Uint8Array {
  if (!Number.isSafeInteger(totalSamples) || totalSamples < 0) {
    throw new RangeError(`totalSamples must be non-negative integer, got ${totalSamples}`);
  }
  const mix = new Float32Array(totalSamples);
  for (const clip of clips) {
    const gain = clip.gain ?? 1.0;
    const start = Math.max(0, Math.floor(clip.startSample));
    for (let i = 0; i < clip.samples.length; i++) {
      const dst = start + i;
      if (dst >= totalSamples) break;
      const sampleVal = (clip.samples[i] ?? 0) / 32768;
      mix[dst] = (mix[dst] ?? 0) + sampleVal * gain;
    }
  }

  const channels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataBytes = totalSamples * channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(AUDIO_SAMPLE_RATE, 24);
  buf.writeUInt32LE(AUDIO_SAMPLE_RATE * channels * bytesPerSample, 28);
  buf.writeUInt16LE(channels * bytesPerSample, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < totalSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, mix[i] ?? 0));
    const pcm = Math.round(clamped * 32767);
    const offset = 44 + i * 4;
    buf.writeInt16LE(pcm, offset);
    buf.writeInt16LE(pcm, offset + 2);
  }
  return buf;
}
