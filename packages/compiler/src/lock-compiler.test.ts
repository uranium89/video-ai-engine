import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPacks } from '@video-ai-engine/catalog';
import type { FrozenSpeech, ProjectSource } from '@video-ai-engine/contracts';
import { compileProjectLock, verifyProjectLock } from './lock-compiler.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const EXAMPLE_PATH = resolve(ROOT, 'docs/examples/project.json');
const SEED_PACK = resolve(ROOT, 'packs/seed-m1');

const MOCK_SPEECH: Readonly<Record<string, FrozenSpeech>> = {
  'intro:0': {
    pcmHash: 'a'.repeat(64),
    sampleRate: 48000,
    channels: 1,
    sampleCount: 48000,
    words: [
      { offsetTicks: 0, durationTicks: 4_000_000, text: 'Let' },
      { offsetTicks: 4_000_000, durationTicks: 4_000_000, text: 'us' },
    ],
    visemes: [
      { offsetTicks: 0, id: 1 },
      { offsetTicks: 2_000_000, id: 7 },
    ],
  },
};

describe('BR-M2-007: canonical immutable lock compiler', () => {
  it('produces identical lockHash on repeated compilations', () => {
    const project = JSON.parse(readFileSync(EXAMPLE_PATH, 'utf8')) as ProjectSource;
    const loaded = loadPacks([SEED_PACK]);
    expect(loaded.ok).toBe(true);
    const lock1 = compileProjectLock(project, loaded.registry, MOCK_SPEECH);
    const lock2 = compileProjectLock(project, loaded.registry, MOCK_SPEECH);
    expect(lock1.lockHash).toBe(lock2.lockHash);
    expect(JSON.stringify(lock1)).toBe(JSON.stringify(lock2));
    expect(verifyProjectLock(lock1).valid).toBe(true);
    expect(Object.isFrozen(lock1)).toBe(true);
  });

  it('rejects any mutated field or unsupported lock version', () => {
    const project = JSON.parse(readFileSync(EXAMPLE_PATH, 'utf8')) as ProjectSource;
    const loaded = loadPacks([SEED_PACK]);
    expect(loaded.ok).toBe(true);
    const lock = compileProjectLock(project, loaded.registry, MOCK_SPEECH);

    const tampered = { ...lock, seed: lock.seed + 1 };
    const report = verifyProjectLock(tampered);
    expect(report.valid).toBe(false);
    expect(report.errors[0]?.code).toBe('INTEGRITY_FAILED');

    const badVersion = { ...lock, version: 2 };
    expect(verifyProjectLock(badVersion).valid).toBe(false);
  });
});
