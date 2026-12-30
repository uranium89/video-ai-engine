import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FrozenSpeechCache } from './cache.js';
import { computeSpeechCacheKey, MockSpeechProvider } from './mock-provider.js';
import { decodeMonoWav, mixMonoToStereoWav } from './wav.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'video-ai-speech-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d !== undefined) rmSync(d, { recursive: true, force: true });
  }
});

describe('BR-M1-007: offline mock speech and frozen cache', () => {
  it('generates deterministic 48kHz mono PCM, words, and visemes 0..21', () => {
    const provider = new MockSpeechProvider();
    const req = {
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'Xin chào Việt Nam!',
      lipSync: true,
    };
    const r1 = provider.synthesizeWithAudio(req);
    const r2 = provider.synthesizeWithAudio(req);

    expect(r1.metadata).toEqual(r2.metadata);
    expect(r1.metadata.sampleRate).toBe(48000);
    expect(r1.metadata.channels).toBe(1);
    expect(r1.metadata.words.map((w) => w.text)).toEqual(['Xin', 'chào', 'Việt', 'Nam!']);

    // Monotonic timestamps and valid viseme range
    for (let i = 1; i < r1.metadata.words.length; i++) {
      expect(r1.metadata.words[i]!.offsetTicks).toBeGreaterThan(
        r1.metadata.words[i - 1]!.offsetTicks,
      );
    }
    expect(r1.metadata.visemes.length).toBeGreaterThan(0);
    expect(r1.metadata.visemes.every((v) => v.id >= 0 && v.id <= 21)).toBe(true);

    const decoded = decodeMonoWav(r1.wavBytes);
    expect(decoded.sampleRate).toBe(48000);
    expect(decoded.channels).toBe(1);
    expect(decoded.samples.length).toBe(r1.metadata.sampleCount);
  });

  it('caches atomically, hits cache on repeat, and detects corruption', () => {
    const dir = makeTempDir();
    const cache = new FrozenSpeechCache(dir);
    const req = {
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'Hello world.',
      lipSync: true,
    };
    const first = cache.prepareMock(req);
    expect(first.cacheHit).toBe(false);

    const second = cache.prepareMock(req);
    expect(second.cacheHit).toBe(true);
    expect(second.metadata.pcmHash).toBe(first.metadata.pcmHash);

    // Corrupt cached WAV and confirm integrity failure.
    const raw = Buffer.from(readFileSync(first.wavPath));
    raw[raw.length - 1] = (raw[raw.length - 1] ?? 0) ^ 0xff;
    writeFileSync(first.wavPath, raw);
    expect(() => cache.prepareMock(req)).toThrow(/INTEGRITY_FAILED/);
  });

  it('enforces character budget and AbortSignal cancellation', () => {
    const cache = new FrozenSpeechCache(makeTempDir());
    const req = { voice: 'v', locale: 'en-US', text: 'Too long text', lipSync: false };
    expect(() => cache.prepareMock(req, new MockSpeechProvider(), { maxCharacters: 5 })).toThrow(
      /budget/,
    );
    const controller = new AbortController();
    controller.abort();
    expect(() =>
      cache.prepareMock(req, new MockSpeechProvider(), { signal: controller.signal }),
    ).toThrow(/canceled/);
  });

  it('computes stable cache keys and mixes exact-length stereo WAV', () => {
    const k1 = computeSpeechCacheKey('mock', {
      voice: 'a',
      locale: 'en-US',
      text: 'hi',
      lipSync: true,
    });
    const k2 = computeSpeechCacheKey('mock', {
      voice: 'a',
      locale: 'en-US',
      text: 'hi',
      lipSync: true,
    });
    expect(k1).toBe(k2);

    const samples = new Int16Array(1600);
    samples.fill(10000);
    const stereo = mixMonoToStereoWav([{ startSample: 0, samples }], 4800);
    // 44-byte header + 4800 samples * 2 channels * 2 bytes
    expect(stereo.byteLength).toBe(44 + 4800 * 4);
  });
});
