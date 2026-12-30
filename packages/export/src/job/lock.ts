import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import type { JobLockRecord } from './types.js';

export const JOB_LOCK_FILENAME = 'job.lock';

export class JobOwnershipError extends Error {
  readonly code = 'RESOURCE_LIMIT' as const;
  constructor(message: string) {
    super(message);
    this.name = 'JobOwnershipError';
  }
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return false;
    // EPERM means the process exists but is owned by another user.
    return true;
  }
}

export interface AcquiredJobLock {
  readonly lockPath: string;
  readonly record: JobLockRecord;
  readonly recoveredStale: boolean;
  release(): void;
}

/**
 * Reads the current job lock file if present. Returns null if absent.
 */
export function readJobLock(jobDir: string): JobLockRecord | null {
  const lockPath = join(jobDir, JOB_LOCK_FILENAME);
  if (!existsSync(lockPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<JobLockRecord>;
    if (
      typeof parsed.pid === 'number' &&
      typeof parsed.startedAt === 'string' &&
      typeof parsed.hostname === 'string' &&
      typeof parsed.jobId === 'string'
    ) {
      return {
        pid: parsed.pid,
        startedAt: parsed.startedAt,
        hostname: parsed.hostname,
        jobId: parsed.jobId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Acquires an exclusive process lock for a job directory per BR-M4-002.
 * Uses atomic exclusive create ('wx'). Only recovers stale locks when the recorded PID is dead.
 */
export function acquireJobLock(jobDir: string, jobId: string): AcquiredJobLock {
  mkdirSync(jobDir, { recursive: true });
  const lockPath = join(jobDir, JOB_LOCK_FILENAME);
  const record: JobLockRecord = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    hostname: hostname(),
    jobId,
  };

  let recoveredStale = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx');
      try {
        writeSync(fd, `${JSON.stringify(record, null, 2)}\n`, undefined, 'utf8');
      } finally {
        closeSync(fd);
      }
      let released = false;
      return {
        lockPath,
        record,
        recoveredStale,
        release(): void {
          if (released) return;
          released = true;
          try {
            const current = readJobLock(jobDir);
            if (current && current.pid === record.pid && current.startedAt === record.startedAt) {
              unlinkSync(lockPath);
            }
          } catch {
            // Lock already removed during shutdown.
          }
        },
      };
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw err;

      const existing = readJobLock(jobDir);
      if (existing === null) {
        throw new JobOwnershipError(
          `Job "${jobId}" lock file exists but is unreadable; refusing to steal unknown ownership (${lockPath}).`,
        );
      }
      if (isPidAlive(existing.pid)) {
        throw new JobOwnershipError(
          `Job "${jobId}" is already locked by live PID ${existing.pid} (started ${existing.startedAt}).`,
        );
      }

      // Recorded PID is confirmed dead (ESRCH): remove stale lock and retry once atomically.
      try {
        unlinkSync(lockPath);
        recoveredStale = true;
      } catch (unlinkErr: unknown) {
        if ((unlinkErr as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw unlinkErr;
        }
      }
    }
  }

  throw new JobOwnershipError(`Failed to acquire exclusive lock for job "${jobId}" after stale recovery.`);
}
