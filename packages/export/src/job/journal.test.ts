import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  acquireJobLock,
  checkDiskSpaceForFrames,
  CHUNKS_DIRNAME,
  commitChunk,
  computeChunkRanges,
  computeJobKey,
  isValidJobTransition,
  JobOwnershipError,
  STAGING_DIRNAME,
  transitionJobState,
  verifyCommittedChunks,
  type JobJournal,
} from '../index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'vae-m4-journal-'));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe('BR-M4-001: Job key & state machine', () => {
  const baseKey = {
    lockHash: 'abc123',
    profile: { width: 1920, height: 1080, fps: 30 as const },
    requestedBackend: 'webgl' as const,
    resolvedBackend: 'webgl' as const,
    encoder: 'h264_videotoolbox' as const,
    browserVersion: '130.0',
    pixiVersion: '8.24.0',
    chunkFrames: 150,
  };

  it('produces identical jobKey for identical inputs and invalidates on mutation', () => {
    const k1 = computeJobKey(baseKey);
    const k2 = computeJobKey({ ...baseKey });
    const k3 = computeJobKey({ ...baseKey, lockHash: 'def456' });
    const k4 = computeJobKey({ ...baseKey, resolvedBackend: 'webgpu' });
    const k5 = computeJobKey({ ...baseKey, encoder: 'libx264' });
    expect(k1).toBe(k2);
    const mesh = computeJobKey({ ...baseKey, rigRuntime: 'mesh-v1' });
    expect(mesh).not.toBe(k1);
    expect(computeJobKey({ ...baseKey, rigRuntime: 'dragonbones-8.0.3-v1' })).not.toBe(mesh);
    expect(computeJobKey({ ...baseKey, adapter: 'Metal' })).not.toBe(k1);
    expect(computeJobKey({ ...baseKey, adapter: 'Metal' })).not.toBe(
      computeJobKey({ ...baseKey, adapter: 'SwiftShader' }),
    );
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);
    expect(k1).not.toBe(k5);
  });

  it('enforces valid state transitions and rejects invalid jumps', () => {
    expect(isValidJobTransition('QUEUED', 'PREPARING')).toBe(true);
    expect(isValidJobTransition('PREPARING', 'RENDERING')).toBe(true);
    expect(isValidJobTransition('RENDERING', 'MIXING')).toBe(true);
    expect(isValidJobTransition('RENDERING', 'CANCELED')).toBe(true);
    expect(isValidJobTransition('CANCELED', 'RENDERING')).toBe(true);
    expect(isValidJobTransition('QUEUED', 'COMPLETE')).toBe(false);
    expect(isValidJobTransition('COMPLETE', 'RENDERING')).toBe(false);

    const now = new Date().toISOString();
    const journal: JobJournal = {
      schemaVersion: 1,
      jobKey: 'k1',
      lockHash: 'h1',
      lockPath: '/tmp/lock.json',
      packDirs: [],
      outDir: '/tmp/out',
      cacheDir: '/tmp/cache',
      projectId: 'p1',
      totalFrames: 30,
      totalSamples: 48000,
      profile: { width: 1280, height: 720, fps: 30 },
      requestedBackend: 'webgl',
      resolvedBackend: 'webgl',
      encoder: 'libx264',
      browserVersion: '1',
      pixiVersion: '8',
      chunkFrames: 15,
      state: 'QUEUED',
      completedFrames: 0,
      committedChunkIds: [],
      createdAt: now,
      updatedAt: now,
      attempts: [{ attemptId: 1, pid: process.pid, startedAt: now, state: 'QUEUED' }],
    };

    const next = transitionJobState(journal, 'PREPARING');
    expect(next.state).toBe('PREPARING');
    expect(() => transitionJobState(next, 'COMPLETE')).toThrow(/Invalid job state transition/);
  });
});

describe('BR-M4-002: Exclusive job ownership & stale lock recovery', () => {
  it('rejects concurrent ownership by live PID and releases cleanly', () => {
    const dir = makeTempDir();
    const lock = acquireJobLock(dir, 'job-1');
    expect(lock.recoveredStale).toBe(false);
    expect(() => acquireJobLock(dir, 'job-1')).toThrow(JobOwnershipError);
    lock.release();

    const lock2 = acquireJobLock(dir, 'job-1');
    expect(lock2.recoveredStale).toBe(false);
    lock2.release();
  });

  it('recovers stale lock when recorded PID is dead', () => {
    const dir = makeTempDir();
    const staleLockPath = join(dir, 'job.lock');
    writeFileSync(
      staleLockPath,
      JSON.stringify({
        pid: 99999999,
        startedAt: '2020-01-01T00:00:00.000Z',
        hostname: 'test-host',
        jobId: 'job-stale',
      }),
      'utf8',
    );

    const acquired = acquireJobLock(dir, 'job-stale');
    expect(acquired.recoveredStale).toBe(true);
    expect(acquired.record.pid).toBe(process.pid);
    acquired.release();
  });
});

describe('BR-M4-003: Atomic chunk commit & hash corruption recovery', () => {
  it('commits chunks atomically, cleans crash staging, and detects corrupted PNGs', () => {
    const dir = makeTempDir();
    const jobKey = 'job-key-001';
    const ranges = computeChunkRanges(6, 3);
    expect(ranges).toHaveLength(2);

    // Commit both chunks.
    commitChunk(
      dir,
      jobKey,
      ranges[0]!,
      [0, 1, 2].map((f) => ({ frame: f, png: Buffer.from(`png-frame-${f}`) })),
    );
    commitChunk(
      dir,
      jobKey,
      ranges[1]!,
      [3, 4, 5].map((f) => ({ frame: f, png: Buffer.from(`png-frame-${f}`) })),
    );

    // Simulate leftover crash staging directory.
    const crashStaging = join(dir, STAGING_DIRNAME, 'partial-crash');
    mkdirSync(crashStaging, { recursive: true });
    writeFileSync(join(crashStaging, '00000000.png'), Buffer.from('half-written'));

    const cleanReport = verifyCommittedChunks(dir, jobKey, 6, 3);
    expect(cleanReport.stagingCleaned).toBe(1);
    expect(existsSync(crashStaging)).toBe(false);
    expect(cleanReport.validRanges).toHaveLength(2);
    expect(cleanReport.missingRanges).toHaveLength(0);
    expect(cleanReport.corruptedChunkIds).toHaveLength(0);

    // Corrupt a single PNG in chunk 1.
    const corruptFile = join(dir, CHUNKS_DIRNAME, ranges[1]!.id, '00000004.png');
    writeFileSync(corruptFile, Buffer.from('TAMPERED!'));

    const recoveryReport = verifyCommittedChunks(dir, jobKey, 6, 3);
    expect(recoveryReport.validRanges.map((r) => r.id)).toEqual([ranges[0]!.id]);
    expect(recoveryReport.corruptedChunkIds).toEqual([ranges[1]!.id]);
    expect(recoveryReport.missingRanges.map((r) => r.id)).toEqual([ranges[1]!.id]);
    expect(recoveryReport.completedFrames).toBe(3);
  });
});

describe('BR-M4-005: Disk space preflight with 20% safety margin', () => {
  it('enforces requiredBytes = ceil(remaining * median * 1.20)', () => {
    const dir = makeTempDir();
    const ok = checkDiskSpaceForFrames(dir, 100, [1000, 2000, 3000], 300_000);
    expect(ok.medianFrameBytes).toBe(2000);
    expect(ok.estimatedBytes).toBe(200_000);
    expect(ok.requiredBytes).toBe(240_000);
    expect(ok.ok).toBe(true);

    const low = checkDiskSpaceForFrames(dir, 100, [1000, 2000, 3000], 239_999);
    expect(low.ok).toBe(false);
  });
});
