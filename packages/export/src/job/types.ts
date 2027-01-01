import { createHash } from 'node:crypto';
import {
  canonicalJsonStringify,
  type BackendReceipt,
  type Fps,
  type RendererBackend,
} from '@video-ai-engine/contracts';
import type { ProbeVerification } from '../ffmpeg/probe.js';
import type { VideoEncoder } from '../ffmpeg/runner.js';

export type JobState =
  | 'QUEUED'
  | 'PREPARING'
  | 'RENDERING'
  | 'MIXING'
  | 'ENCODING'
  | 'VERIFYING'
  | 'COMPLETE'
  | 'CANCELED'
  | 'FAILED';

export interface JobKeyInput {
  readonly rigRuntime?: string;
  readonly adapter?: string;
  readonly lockHash: string;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly requestedBackend: RendererBackend;
  readonly resolvedBackend: RendererBackend;
  readonly encoder: VideoEncoder;
  readonly browserVersion: string;
  readonly pixiVersion: string;
  readonly chunkFrames: number;
}

export interface JobAttempt {
  readonly attemptId: number;
  readonly pid: number;
  readonly startedAt: string;
  readonly endedAt?: string;
  readonly state: JobState;
  readonly error?: string;
}

export interface ChunkRange {
  readonly id: string;
  readonly startFrame: number;
  readonly endFrame: number; // exclusive
}

export interface ChunkFileEntry {
  readonly name: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface ChunkManifest {
  readonly schemaVersion: 1;
  readonly jobKey: string;
  readonly id: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly committedAt: string;
  readonly files: readonly ChunkFileEntry[];
}

export interface JobJournal {
  readonly schemaVersion: 1;
  readonly jobKey: string;
  readonly lockHash: string;
  readonly lockPath: string;
  readonly packDirs: readonly string[];
  readonly outDir: string;
  readonly cacheDir: string;
  readonly projectId: string;
  readonly totalFrames: number;
  readonly totalSamples: number;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly requestedBackend: RendererBackend;
  readonly resolvedBackend: RendererBackend;
  readonly encoder: VideoEncoder;
  readonly browserVersion: string;
  readonly pixiVersion: string;
  readonly chunkFrames: number;
  readonly state: JobState;
  readonly completedFrames: number;
  readonly committedChunkIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly attempts: readonly JobAttempt[];
  readonly lastError?: string;
}

export interface JobLockRecord {
  readonly pid: number;
  readonly startedAt: string;
  readonly hostname: string;
  readonly jobId: string;
}

export interface RenderReceipt {
  readonly timestamp: string;
  readonly jobKey: string;
  readonly lockHash: string;
  readonly compilerVersion: string;
  readonly templateVersion: string;
  readonly projectId: string;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly frames: number;
  readonly audioSamples: number;
  readonly chunkFrames: number;
  readonly chunksCommitted: number;
  readonly chunksReused: number;
  readonly backend: BackendReceipt;
  readonly encoder: VideoEncoder;
  readonly renderMetrics: {
    readonly p50CaptureMs: number;
    readonly p95CaptureMs: number;
    readonly totalWallMs: number;
    readonly peakRssBytes: number;
    readonly medianPngBytes: number;
  };
  readonly ffmpegArgs: readonly string[];
  readonly probe: ProbeVerification;
}

const ALLOWED_TRANSITIONS: Readonly<Record<JobState, readonly JobState[]>> = {
  QUEUED: ['PREPARING', 'CANCELED', 'FAILED'],
  PREPARING: ['RENDERING', 'CANCELED', 'FAILED'],
  RENDERING: ['MIXING', 'CANCELED', 'FAILED'],
  MIXING: ['ENCODING', 'CANCELED', 'FAILED'],
  ENCODING: ['VERIFYING', 'CANCELED', 'FAILED'],
  VERIFYING: ['COMPLETE', 'CANCELED', 'FAILED'],
  COMPLETE: [],
  CANCELED: ['PREPARING', 'RENDERING'],
  FAILED: ['PREPARING', 'RENDERING'],
};

/**
 * Validates job state transitions per BR-M4-001.
 */
export function isValidJobTransition(from: JobState, to: JobState): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Computes canonical immutable SHA-256 jobKey per BR-M4-001.
 */
export function computeJobKey(input: JobKeyInput): string {
  const canonical = canonicalJsonStringify({
    ...(input.rigRuntime ? { rigRuntime: input.rigRuntime } : {}),
    ...(input.adapter ? { adapter: input.adapter } : {}),
    browserVersion: input.browserVersion,
    chunkFrames: input.chunkFrames,
    encoder: input.encoder,
    lockHash: input.lockHash,
    pixiVersion: input.pixiVersion,
    profile: {
      fps: input.profile.fps,
      height: input.profile.height,
      width: input.profile.width,
    },
    requestedBackend: input.requestedBackend,
    resolvedBackend: input.resolvedBackend,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function formatChunkId(startFrame: number, endFrame: number): string {
  const endInclusive = Math.max(startFrame, endFrame - 1);
  return `${String(startFrame).padStart(6, '0')}-${String(endInclusive).padStart(6, '0')}`;
}
