import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AzureProviderError,
  AzureSpeechProvider,
  computeExtendedSpeechCacheKey,
  type AzureSpeechTransport,
  type AzureSynthesisOutput,
} from './azure-provider.js';
import { FrozenSpeechCache } from './cache.js';
import { encodeMonoWav } from './wav.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'video-ai-azure-'));
  tempDirs.push(dir);
  return dir;
}

function makeTestOutput(
  overrides: Partial<AzureSynthesisOutput> = {},
): AzureSynthesisOutput {
  const samples = new Int16Array(24_000); // 0.5s at 48 kHz
  samples.fill(2000);
  return {
    wavBytes: encodeMonoWav(samples, 48_000),
    words: [
      { offsetTicks: 0, durationTicks: 2_000_000, text: 'Hello', boundaryType: 'Word' },
      { offsetTicks: 2_000_000, durationTicks: 500_000, text: '.', boundaryType: 'Punctuation' },
      { offsetTicks: 2_500_000, durationTicks: 2_000_000, text: 'world', boundaryType: 'Word' },
    ],
    visemes: [
      { offsetTicks: 0, id: 1 },
      { offsetTicks: 2_500_000, id: 4 },
      { offsetTicks: 4_500_000, id: 0 },
    ],
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d !== undefined) rmSync(d, { recursive: true, force: true });
  }
});

describe('BR-M3-002 / BR-M3-003 / BR-M3-004: AzureSpeechProvider & extended cache', () => {
  it('synthesizes via mock transport, filters punctuation boundaries, and emits redacted receipt', async () => {
    let capturedSsml = '';
    const transport: AzureSpeechTransport = {
      synthesize(ssml) {
        capturedSsml = ssml;
        return Promise.resolve(makeTestOutput());
      },
    };
    const provider = new AzureSpeechProvider({
      subscriptionKey: 'super-secret-key-value',
      region: 'eastus',
      transport,
    });

    const result = await provider.synthesizeWithAudio({
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'Hello world.',
      lipSync: true,
    });

    expect(capturedSsml).toContain('<voice name="en-US-AndrewNeural">Hello world.</voice>');
    expect(result.metadata.words.map((w) => w.text)).toEqual(['Hello', 'world']);
    expect(result.metadata.visemes).toHaveLength(3);
    expect(result.receipt.region).toBe('eastus');
    expect(result.receipt.degradedLipSync).toBe(false);
    expect(JSON.stringify(result.receipt)).not.toContain('super-secret-key-value');
  });

  it('redacts subscription key from thrown error messages', async () => {
    const secret = 'my-azure-secret-12345';
    const transport: AzureSpeechTransport = {
      synthesize() {
        return Promise.reject(new Error(`Auth failed for key ${secret}`));
      },
    };
    const provider = new AzureSpeechProvider({
      subscriptionKey: secret,
      region: 'eastus',
      transport,
    });

    await expect(
      provider.synthesizeWithAudio({
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Hello',
        lipSync: false,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AzureProviderError &&
        !err.message.includes(secret) &&
        err.message.includes('[REDACTED]')
      );
    });
  });

  it('enforces character budget, timeout, and AbortSignal cancellation', async () => {
    const neverEnding: AzureSpeechTransport = {
      synthesize(_ssml, _opts, signal) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        });
      },
    };

    const budgetProvider = new AzureSpeechProvider({
      region: 'eastus',
      transport: neverEnding,
      maxCharacters: 5,
    });
    await expect(
      budgetProvider.synthesizeWithAudio({
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Hello world',
        lipSync: false,
      }),
    ).rejects.toThrow(/budget/);

    const timeoutProvider = new AzureSpeechProvider({
      region: 'eastus',
      transport: neverEnding,
      timeoutMs: 25,
    });
    await expect(
      timeoutProvider.synthesizeWithAudio({
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Hi',
        lipSync: false,
      }),
    ).rejects.toThrow();

    const controller = new AbortController();
    controller.abort();
    await expect(
      timeoutProvider.synthesizeWithAudio(
        {
          voice: 'en-US-AndrewNeural',
          locale: 'en-US',
          text: 'Hi',
          lipSync: false,
        },
        controller.signal,
      ),
    ).rejects.toThrow();
  });

  it('retries at most once on transient error when maxRetries=1', async () => {
    let calls = 0;
    const flaky: AzureSpeechTransport = {
      synthesize() {
        calls++;
        if (calls === 1) {
          return Promise.reject(
            new AzureProviderError('PROVIDER_FAILURE', '429 transient', { transient: true }),
          );
        }
        return Promise.resolve(makeTestOutput());
      },
    };
    const provider = new AzureSpeechProvider({
      region: 'eastus',
      transport: flaky,
      maxRetries: 1,
    });

    const result = await provider.synthesizeWithAudio({
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'Retry test',
      lipSync: true,
    });
    expect(calls).toBe(2);
    expect(result.metadata.visemes.length).toBe(3);
  });

  it('enforces empty viseme policy (fail for lipSync=true, warn/degrade for lipSync=false)', async () => {
    const emptyVisemes: AzureSpeechTransport = {
      synthesize() {
        return Promise.resolve(makeTestOutput({ visemes: [] }));
      },
    };
    const provider = new AzureSpeechProvider({
      region: 'eastus',
      transport: emptyVisemes,
    });

    await expect(
      provider.synthesizeWithAudio({
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'No visemes',
        lipSync: true,
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof AzureProviderError && err.code === 'VISEME_MISSING',
    );

    const degraded = await provider.synthesizeWithAudio({
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'No visemes',
      lipSync: false,
    });
    expect(degraded.degradedLipSync).toBe(true);
    expect(degraded.receipt.degradedLipSync).toBe(true);
  });

  it('caches Azure output with extended key, writes receipt, and catches tampering', async () => {
    let calls = 0;
    const transport: AzureSpeechTransport = {
      synthesize() {
        calls++;
        return Promise.resolve(makeTestOutput());
      },
    };
    const provider = new AzureSpeechProvider({
      region: 'southeastasia',
      transport,
    });
    const cache = new FrozenSpeechCache(makeTempDir());
    const req = {
      voice: 'vi-VN-HoaiMyNeural',
      locale: 'vi-VN',
      text: 'Xin chào!',
      lipSync: true,
    };

    const first = await cache.prepareAzure(req, provider);
    expect(first.cacheHit).toBe(false);
    expect(calls).toBe(1);
    expect(first.receiptPath).toBeDefined();
    expect(existsSync(first.receiptPath!)).toBe(true);

    const second = await cache.prepareAzure(req, provider);
    expect(second.cacheHit).toBe(true);
    expect(second.receipt?.cacheHit).toBe(true);
    expect(calls).toBe(1);

    // Region change must produce distinct cache key.
    const kEast = computeExtendedSpeechCacheKey({
      provider: 'azure',
      region: 'eastus',
      voice: 'v',
      locale: 'en-US',
      ssml: '<speak/>',
      format: 'Riff48Khz16BitMonoPcm',
      normalizerVersion: '1.0.0-m3',
    });
    const kWest = computeExtendedSpeechCacheKey({
      provider: 'azure',
      region: 'westus',
      voice: 'v',
      locale: 'en-US',
      ssml: '<speak/>',
      format: 'Riff48Khz16BitMonoPcm',
      normalizerVersion: '1.0.0-m3',
    });
    expect(kEast).not.toBe(kWest);

    // Corrupt WAV and verify integrity failure on read.
    const raw = Buffer.from(readFileSync(first.wavPath));
    raw[raw.length - 1] = (raw[raw.length - 1] ?? 0) ^ 0xff;
    writeFileSync(first.wavPath, raw);
    await expect(cache.prepareAzure(req, provider)).rejects.toThrow(/INTEGRITY_FAILED/);
  });
});
