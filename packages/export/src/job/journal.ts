import { createHash } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  formatChunkId,
  isValidJobTransition,
  type ChunkFileEntry,
  type ChunkManifest,
  type ChunkRange,
  type JobJournal,
  type JobState,
} from './types.js';

export const JOURNAL_FILENAME = 'journal.json';
export const CHUNKS_DIRNAME = 'chunks';
export const STAGING_DIRNAME = 'staging';
export const CHUNK_MANIFEST_FILENAME = 'manifest.json';
export const DISK_SAFETY_MARGIN = 1.2;

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function writeFileAtomicSync(targetPath: string, data: Buffer | string): void {
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const fd = openSync(tmpPath, 'w');
  try {
    if (typeof data === 'string') {
      writeSync(fd, data, undefined, 'utf8');
    } else {
      writeSync(fd, data);
    }
    try {
      fsyncSync(fd);
    } catch {
      // fsync may be unsupported on some virtual filesystems.
    }
  } finally {
    closeSync(fd);
  }
  renameWithRetrySync(tmpPath, targetPath);
}

/**
 * Bounded transient IO retry (<=2 retries with small jitter) for atomic rename only.
 */
function renameWithRetrySync(from: string, to: string): void {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code;
      const transient = code === 'EBUSY' || code === 'EAGAIN' || code === 'EPERM';
      if (!transient || attempt === maxRetries) {
        throw err;
      }
    }
  }
}

export function computeChunkRanges(totalFrames: number, chunkFrames: number): ChunkRange[] {
  if (!Number.isInteger(totalFrames) || totalFrames <= 0) {
    throw new RangeError(`totalFrames must be a positive integer, got ${totalFrames}`);
  }
  if (!Number.isInteger(chunkFrames) || chunkFrames <= 0) {
    throw new RangeError(`chunkFrames must be a positive integer, got ${chunkFrames}`);
  }
  const ranges: ChunkRange[] = [];
  for (let start = 0; start < totalFrames; start += chunkFrames) {
    const end = Math.min(totalFrames, start + chunkFrames);
    ranges.push({
      id: formatChunkId(start, end),
      startFrame: start,
      endFrame: end,
    });
  }
  return ranges;
}

export function readJobJournal(jobDir: string): JobJournal | null {
  const journalPath = join(jobDir, JOURNAL_FILENAME);
  if (!existsSync(journalPath)) return null;
  const raw = readFileSync(journalPath, 'utf8');
  return JSON.parse(raw) as JobJournal;
}

export function writeJobJournal(jobDir: string, journal: JobJournal): void {
  mkdirSync(jobDir, { recursive: true });
  const journalPath = join(jobDir, JOURNAL_FILENAME);
  const updated: JobJournal = {
    ...journal,
    updatedAt: new Date().toISOString(),
  };
  writeFileAtomicSync(journalPath, `${JSON.stringify(updated, null, 2)}\n`);
}

export function transitionJobState(
  journal: JobJournal,
  nextState: JobState,
  extra?: {
    readonly error?: string;
    readonly completedFrames?: number;
    readonly committedChunkIds?: readonly string[];
  },
): JobJournal {
  if (!isValidJobTransition(journal.state, nextState)) {
    throw new Error(`Invalid job state transition: ${journal.state} -> ${nextState}`);
  }
  const now = new Date().toISOString();
  const attempts = [...journal.attempts];
  const lastIdx = attempts.length - 1;
  if (lastIdx >= 0) {
    const last = attempts[lastIdx];
    if (last !== undefined) {
      const isTerminal =
        nextState === 'COMPLETE' || nextState === 'CANCELED' || nextState === 'FAILED';
      attempts[lastIdx] = {
        ...last,
        state: nextState,
        ...(isTerminal ? { endedAt: now } : {}),
        ...(extra?.error !== undefined ? { error: extra.error } : {}),
      };
    }
  }
  return {
    ...journal,
    state: nextState,
    completedFrames: extra?.completedFrames ?? journal.completedFrames,
    committedChunkIds: extra?.committedChunkIds ?? journal.committedChunkIds,
    updatedAt: now,
    attempts,
    ...(extra?.error !== undefined ? { lastError: extra.error } : {}),
  };
}

/**
 * Removes any leftover partial chunk staging directories from prior crashes (BR-M4-003).
 */
export function cleanupStagingDirs(jobDir: string): number {
  const stagingRoot = join(jobDir, STAGING_DIRNAME);
  if (!existsSync(stagingRoot)) return 0;
  let removed = 0;
  for (const entry of readdirSync(stagingRoot)) {
    rmSync(join(stagingRoot, entry), { recursive: true, force: true });
    removed++;
  }
  return removed;
}

/**
 * Atomically writes a chunk of PNG frames plus manifest.json with SHA-256 hashes (BR-M4-003).
 */
export function commitChunk(
  jobDir: string,
  jobKey: string,
  range: ChunkRange,
  frames: readonly { readonly frame: number; readonly png: Buffer }[],
): ChunkManifest {
  const expectedCount = range.endFrame - range.startFrame;
  if (frames.length !== expectedCount) {
    throw new Error(
      `Chunk ${range.id} expected ${expectedCount} frames, got ${frames.length}`,
    );
  }

  const stagingDir = join(jobDir, STAGING_DIRNAME, range.id);
  const committedRoot = join(jobDir, CHUNKS_DIRNAME);
  const targetDir = join(committedRoot, range.id);

  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });
  mkdirSync(committedRoot, { recursive: true });

  const files: ChunkFileEntry[] = [];
  for (let i = 0; i < frames.length; i++) {
    const item = frames[i];
    const expectedFrame = range.startFrame + i;
    if (item === undefined || item.frame !== expectedFrame) {
      rmSync(stagingDir, { recursive: true, force: true });
      throw new Error(
        `Chunk ${range.id} frame order mismatch: expected ${expectedFrame}, got ${String(item?.frame)}`,
      );
    }
    const name = `${String(item.frame).padStart(8, '0')}.png`;
    const filePath = join(stagingDir, name);
    const fd = openSync(filePath, 'w');
    try {
      writeSync(fd, item.png);
      try {
        fsyncSync(fd);
      } catch {
        // Ignore fsync error on virtual FS.
      }
    } finally {
      closeSync(fd);
    }
    files.push({
      name,
      sha256: sha256Buffer(item.png),
      bytes: item.png.length,
    });
  }

  const manifest: ChunkManifest = {
    schemaVersion: 1,
    jobKey,
    id: range.id,
    startFrame: range.startFrame,
    endFrame: range.endFrame,
    committedAt: new Date().toISOString(),
    files,
  };
  writeFileAtomicSync(
    join(stagingDir, CHUNK_MANIFEST_FILENAME),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  // Replace existing target (e.g., after corruption detection) atomically.
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  renameWithRetrySync(stagingDir, targetDir);
  return manifest;
}

export interface ChunkVerificationReport {
  readonly validRanges: readonly ChunkRange[];
  readonly missingRanges: readonly ChunkRange[];
  readonly corruptedChunkIds: readonly string[];
  readonly stagingCleaned: number;
  readonly completedFrames: number;
  readonly pngBytesTotal: number;
  readonly sampleFrameBytes: readonly number[];
}

/**
 * Re-verifies every committed chunk's manifest and file SHA-256 hashes on resume (BR-M4-003).
 * Deletes partial staging dirs and corrupted chunk dirs so only clean work is reused.
 */
export function verifyCommittedChunks(
  jobDir: string,
  jobKey: string,
  totalFrames: number,
  chunkFrames: number,
): ChunkVerificationReport {
  const stagingCleaned = cleanupStagingDirs(jobDir);
  const allRanges = computeChunkRanges(totalFrames, chunkFrames);
  const validRanges: ChunkRange[] = [];
  const missingRanges: ChunkRange[] = [];
  const corruptedChunkIds: string[] = [];
  const sampleFrameBytes: number[] = [];
  let completedFrames = 0;
  let pngBytesTotal = 0;

  for (const range of allRanges) {
    const chunkDir = join(jobDir, CHUNKS_DIRNAME, range.id);
    const manifestPath = join(chunkDir, CHUNK_MANIFEST_FILENAME);
    if (!existsSync(chunkDir) || !existsSync(manifestPath)) {
      if (existsSync(chunkDir)) {
        rmSync(chunkDir, { recursive: true, force: true });
        corruptedChunkIds.push(range.id);
      } else {
        missingRanges.push(range);
        continue;
      }
      missingRanges.push(range);
      continue;
    }

    let ok = true;
    let chunkBytes = 0;
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<ChunkManifest>;
      const expectedCount = range.endFrame - range.startFrame;
      if (
        manifest.schemaVersion !== 1 ||
        manifest.jobKey !== jobKey ||
        manifest.id !== range.id ||
        manifest.startFrame !== range.startFrame ||
        manifest.endFrame !== range.endFrame ||
        !Array.isArray(manifest.files) ||
        manifest.files.length !== expectedCount
      ) {
        ok = false;
      } else {
        const entries = manifest.files as readonly ChunkFileEntry[];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const expectedName = `${String(range.startFrame + i).padStart(8, '0')}.png`;
          if (entry === undefined || entry.name !== expectedName) {
            ok = false;
            break;
          }
          const filePath = join(chunkDir, entry.name);
          if (!existsSync(filePath)) {
            ok = false;
            break;
          }
          const stat = statSync(filePath);
          if (stat.size !== entry.bytes) {
            ok = false;
            break;
          }
          const buf = readFileSync(filePath);
          if (sha256Buffer(buf) !== entry.sha256) {
            ok = false;
            break;
          }
          chunkBytes += stat.size;
          if (sampleFrameBytes.length < 30) {
            sampleFrameBytes.push(stat.size);
          }
        }
      }
    } catch {
      ok = false;
    }

    if (ok) {
      validRanges.push(range);
      completedFrames += range.endFrame - range.startFrame;
      pngBytesTotal += chunkBytes;
    } else {
      rmSync(chunkDir, { recursive: true, force: true });
      corruptedChunkIds.push(range.id);
      missingRanges.push(range);
    }
  }

  return {
    validRanges,
    missingRanges,
    corruptedChunkIds,
    stagingCleaned,
    completedFrames,
    pngBytesTotal,
    sampleFrameBytes,
  };
}

/**
 * Materializes a continuous %08d.png directory from committed chunks using hardlinks
 * (falling back to copy across filesystems).
 */
export function materializeFramesDir(
  jobDir: string,
  ranges: readonly ChunkRange[],
  targetFramesDir: string,
): number {
  rmSync(targetFramesDir, { recursive: true, force: true });
  mkdirSync(targetFramesDir, { recursive: true });
  let count = 0;
  for (const range of ranges) {
    const chunkDir = join(jobDir, CHUNKS_DIRNAME, range.id);
    for (let f = range.startFrame; f < range.endFrame; f++) {
      const name = `${String(f).padStart(8, '0')}.png`;
      const src = join(chunkDir, name);
      const dst = join(targetFramesDir, name);
      try {
        linkSync(src, dst);
      } catch {
        copyFileSync(src, dst);
      }
      count++;
    }
  }
  return count;
}

export interface DiskPreflightResult {
  readonly ok: boolean;
  readonly availableBytes: number;
  readonly estimatedBytes: number;
  readonly requiredBytes: number;
  readonly medianFrameBytes: number;
  readonly safetyMargin: number;
}

export function medianNumber(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/**
 * Checks available disk space against remaining frames * median frame size * 1.20 (BR-M4-005).
 */
export function checkDiskSpaceForFrames(
  targetDir: string,
  remainingFrames: number,
  sampleFrameBytes: readonly number[],
  availableBytesOverride?: number,
): DiskPreflightResult {
  const medianBytes = medianNumber(sampleFrameBytes);
  const estimatedBytes = Math.max(0, remainingFrames) * medianBytes;
  const requiredBytes = Math.ceil(estimatedBytes * DISK_SAFETY_MARGIN);
  const availableBytes =
    availableBytesOverride !== undefined
      ? availableBytesOverride
      : (() => {
          mkdirSync(targetDir, { recursive: true });
          const st = statfsSync(targetDir);
          return Number(st.bavail) * Number(st.bsize);
        })();

  return {
    ok: availableBytes >= requiredBytes,
    availableBytes,
    estimatedBytes,
    requiredBytes,
    medianFrameBytes: medianBytes,
    safetyMargin: DISK_SAFETY_MARGIN,
  };
}
