import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { FrozenSpeech, SpeechRequest } from '@video-ai-engine/contracts';
import { computeSpeechCacheKey, MockSpeechProvider, type MockSpeechResult } from './mock-provider.js';

export interface FrozenCacheEntry {
  readonly key: string;
  readonly cacheHit: boolean;
  readonly metadata: FrozenSpeech;
  readonly wavPath: string;
  readonly wavBytes: Uint8Array;
}

export interface CachePrepareOptions {
  readonly maxCharacters?: number;
  readonly signal?: AbortSignal;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function writeAtomic(targetPath: string, data: Uint8Array | string): void {
  const tmpPath = `${targetPath}.tmp.${process.pid}`;
  writeFileSync(tmpPath, data);
  renameSync(tmpPath, targetPath);
}

/**
 * Content-addressed immutable speech cache with atomic commits and SHA-256 verification.
 * Traces to BR-M1-007.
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
      const actualHash = sha256Hex(wavBytes);
      if (actualHash !== metadata.pcmHash) {
        throw new Error(
          `INTEGRITY_FAILED: cached speech WAV hash mismatch for key ${key} (expected ${metadata.pcmHash}, got ${actualHash})`,
        );
      }
      return {
        key,
        cacheHit: true,
        metadata,
        wavPath,
        wavBytes,
      };
    }

    const generated: MockSpeechResult = provider.synthesizeWithAudio(request, options.signal);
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
}
