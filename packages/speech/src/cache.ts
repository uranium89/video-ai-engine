import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type {
  FrozenSpeech,
  SpeechRequest,
  SpeechSynthesisReceipt,
} from '@video-ai-engine/contracts';
import { AUDIO_SAMPLE_RATE } from '@video-ai-engine/timeline';
import {
  AZURE_SPEECH_FORMAT,
  AZURE_SPEECH_NORMALIZER_VERSION,
  computeExtendedSpeechCacheKey,
  type AzureSpeechProvider,
} from './azure-provider.js';
import { computeSpeechCacheKey, MockSpeechProvider, type MockSpeechResult } from './mock-provider.js';
import { buildCanonicalSsml, type SsmlBuildOptions } from './ssml.js';
import { decodeMonoWav } from './wav.js';

export interface FrozenCacheEntry {
  readonly key: string;
  readonly cacheHit: boolean;
  readonly metadata: FrozenSpeech;
  readonly wavPath: string;
  readonly wavBytes: Uint8Array;
  readonly receipt?: SpeechSynthesisReceipt;
  readonly receiptPath?: string;
}

export interface CachePrepareOptions {
  readonly maxCharacters?: number;
  readonly signal?: AbortSignal;
  readonly ssmlOptions?: SsmlBuildOptions;
}

function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function writeAtomic(targetPath: string, data: Uint8Array | string): void {
  const tmpPath = `${targetPath}.tmp.${process.pid}`;
  writeFileSync(tmpPath, data);
  renameSync(tmpPath, targetPath);
}

function verifyWavAndMetadata(wavBytes: Uint8Array, metadata: FrozenSpeech, key: string): void {
  const actualHash = sha256Hex(wavBytes);
  if (actualHash !== metadata.pcmHash) {
    throw new Error(
      `INTEGRITY_FAILED: cached speech WAV hash mismatch for key ${key} (expected ${metadata.pcmHash}, got ${actualHash})`,
    );
  }
  const decoded = decodeMonoWav(wavBytes);
  if (decoded.sampleRate !== AUDIO_SAMPLE_RATE || decoded.channels !== 1) {
    throw new Error(
      `INTEGRITY_FAILED: speech WAV format invalid for key ${key} (${decoded.sampleRate} Hz, ch=${decoded.channels})`,
    );
  }
  if (decoded.samples.length !== metadata.sampleCount) {
    throw new Error(
      `INTEGRITY_FAILED: speech WAV sampleCount mismatch for key ${key} (expected ${metadata.sampleCount}, got ${decoded.samples.length})`,
    );
  }
}

/**
 * Content-addressed immutable speech cache with atomic commits and SHA-256 verification.
 * Traces to BR-M1-007 and BR-M3-003.
 */
export class FrozenSpeechCache {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = resolve(rootDir);
  }

  prepareMock(
    request: SpeechRequest,
    provider: MockSpeechProvider = new MockSpeechProvider(),
    options: CachePrepareOptions = {},
  ): FrozenCacheEntry {
    if (options.signal?.aborted) {
      throw new Error('Speech preparation canceled');
    }
    const maxChars = options.maxCharacters ?? 5000;
    if (request.text.length > maxChars) {
      throw new Error(
        `Speech text length ${request.text.length} exceeds character budget ${maxChars}`,
      );
    }

    mkdirSync(this.rootDir, { recursive: true });
    const key = computeSpeechCacheKey(provider.id, request);
    const metaPath = join(this.rootDir, `${key}.json`);
    const wavPath = join(this.rootDir, `${key}.wav`);

    if (existsSync(metaPath) && existsSync(wavPath)) {
      const metadata = JSON.parse(readFileSync(metaPath, 'utf8')) as FrozenSpeech;
      const wavBytes = readFileSync(wavPath);
      verifyWavAndMetadata(wavBytes, metadata, key);
      return {
        key,
        cacheHit: true,
        metadata,
        wavPath,
        wavBytes,
      };
    }

    const generated: MockSpeechResult = provider.synthesizeWithAudio(request, options.signal);
    verifyWavAndMetadata(generated.wavBytes, generated.metadata, key);
    writeAtomic(wavPath, generated.wavBytes);
    writeAtomic(metaPath, `${JSON.stringify(generated.metadata, null, 2)}\n`);

    return {
      key,
      cacheHit: false,
      metadata: generated.metadata,
      wavPath,
      wavBytes: generated.wavBytes,
    };
  }

  /**
   * Prepares speech using AzureSpeechProvider with extended SSML/region/format cache key,
   * WAV verification, and redacted metadata receipt.
   * Traces to BR-M3-002 and BR-M3-003.
   */
  async prepareAzure(
    request: SpeechRequest,
    provider: AzureSpeechProvider,
    options: CachePrepareOptions = {},
  ): Promise<FrozenCacheEntry> {
    if (options.signal?.aborted) {
      throw new Error('Speech preparation canceled');
    }
    const maxChars = options.maxCharacters ?? 5000;
    if (request.text.length > maxChars) {
      throw new Error(
        `Speech text length ${request.text.length} exceeds character budget ${maxChars}`,
      );
    }

    const ssml = buildCanonicalSsml(request, options.ssmlOptions);
    const ssmlHash = sha256Hex(ssml);
    const key = computeExtendedSpeechCacheKey({
      provider: provider.id,
      region: provider.region,
      voice: request.voice,
      locale: request.locale,
      ssml,
      format: AZURE_SPEECH_FORMAT,
      normalizerVersion: AZURE_SPEECH_NORMALIZER_VERSION,
    });

    mkdirSync(this.rootDir, { recursive: true });
    const metaPath = join(this.rootDir, `${key}.json`);
    const wavPath = join(this.rootDir, `${key}.wav`);
    const receiptPath = join(this.rootDir, `${key}.receipt.json`);

    if (existsSync(metaPath) && existsSync(wavPath)) {
      const metadata = JSON.parse(readFileSync(metaPath, 'utf8')) as FrozenSpeech;
      const wavBytes = readFileSync(wavPath);
      verifyWavAndMetadata(wavBytes, metadata, key);

      let receipt: SpeechSynthesisReceipt | undefined;
      if (existsSync(receiptPath)) {
        const stored = JSON.parse(readFileSync(receiptPath, 'utf8')) as SpeechSynthesisReceipt;
        receipt = { ...stored, cacheHit: true };
      } else {
        receipt = {
          provider: provider.id,
          ...(provider.region.length > 0 ? { region: provider.region } : {}),
          cacheKey: key,
          normalizerVersion: AZURE_SPEECH_NORMALIZER_VERSION,
          ssmlHash,
          pcmHash: metadata.pcmHash,
          sampleRate: 48000,
          channels: 1,
          sampleCount: metadata.sampleCount,
          wordCount: metadata.words.length,
          visemeCount: metadata.visemes.length,
          cacheHit: true,
          degradedLipSync: !request.lipSync && metadata.visemes.length === 0,
          timestamp: new Date().toISOString(),
        };
      }

      return {
        key,
        cacheHit: true,
        metadata,
        wavPath,
        wavBytes,
        receipt,
        receiptPath,
      };
    }

    const generated = await provider.synthesizeWithAudio(request, options.signal);
    verifyWavAndMetadata(generated.wavBytes, generated.metadata, key);

    const receipt: SpeechSynthesisReceipt = {
      ...generated.receipt,
      cacheKey: key,
      cacheHit: false,
    };

    writeAtomic(wavPath, generated.wavBytes);
    writeAtomic(metaPath, `${JSON.stringify(generated.metadata, null, 2)}\n`);
    writeAtomic(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);

    return {
      key,
      cacheHit: false,
      metadata: generated.metadata,
      wavPath,
      wavBytes: generated.wavBytes,
      receipt,
      receiptPath,
    };
  }
}
