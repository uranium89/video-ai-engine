import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AzureSpeechProvider } from './azure-provider.js';
import { FrozenSpeechCache } from './cache.js';

const liveEnabled = process.env['AZURE_SPEECH_LIVE_TEST'] === '1';

/**
 * Opt-in live Azure Speech synthesis test (M3 exit gate).
 * Run manually only with approved credentials and budget:
 *   AZURE_SPEECH_LIVE_TEST=1 AZURE_SPEECH_KEY=... AZURE_SPEECH_REGION=... \
 *     pnpm vitest run --project integration packages/speech/src/azure-provider.live.integration.test.ts
 */
describe.skipIf(!liveEnabled)('M3 Exit Gate: opt-in live Azure voice sample', () => {
  it('synthesizes and freezes a short live sample within strict character budget', async () => {
    const maxChars = Number(process.env['AZURE_SPEECH_MAX_CHARS'] ?? '200');
    const provider = new AzureSpeechProvider({
      maxCharacters: maxChars,
      timeoutMs: 30_000,
    });
    const cache = new FrozenSpeechCache(resolve('out/m3-live-sample'));
    const entry = await cache.prepareAzure(
      {
        voice: process.env['AZURE_SPEECH_VOICE'] ?? 'en-US-AndrewNeural',
        locale: process.env['AZURE_SPEECH_LOCALE'] ?? 'en-US',
        text: 'Welcome to the PixiJS AI Video Engine speech test.',
        lipSync: true,
      },
      provider,
      { maxCharacters: maxChars },
    );

    expect(entry.metadata.sampleRate).toBe(48_000);
    expect(entry.metadata.channels).toBe(1);
    expect(entry.metadata.sampleCount).toBeGreaterThan(0);
    expect(entry.metadata.words.length).toBeGreaterThan(0);
    expect(entry.receipt).toBeDefined();
    expect(entry.receipt?.pcmHash).toBe(entry.metadata.pcmHash);
  });
});
