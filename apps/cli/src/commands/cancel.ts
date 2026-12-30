import { join, resolve } from 'node:path';
import { EXIT_CODES } from '@video-ai-engine/contracts';
import {
  isPidAlive,
  readJobJournal,
  readJobLock,
  transitionJobState,
  writeJobJournal,
} from '@video-ai-engine/export';
import { getFlagValue } from './validate.js';

export function runCancelCommand(args: readonly string[], jsonFlag: boolean): number {
  const jobId = args.find((a) => !a.startsWith('-'));
  if (!jobId) {
    process.stderr.write('Usage: video cancel <job-id> [--jobs-dir .jobs] [--json]\n');
    return EXIT_CODES.VALIDATION;
  }

  const jobsDir = resolve(getFlagValue(args, '--jobs-dir') ?? '.jobs');
  const jobDir = join(jobsDir, jobId);
  const journal = readJobJournal(jobDir);
  if (journal === null) {
    process.stderr.write(`Job journal not found for "${jobId}" under ${jobsDir}.\n`);
    return EXIT_CODES.VALIDATION;
  }

  let signaledPid: number | null = null;
  const activeLock = readJobLock(jobDir);
  if (activeLock !== null && isPidAlive(activeLock.pid)) {
    try {
      process.kill(activeLock.pid, 'SIGTERM');
      signaledPid = activeLock.pid;
    } catch {
      // Process may have exited between check and signal.
    }
  }

  if (journal.state !== 'COMPLETE' && journal.state !== 'CANCELED') {
    const updated = transitionJobState(journal, 'CANCELED', {
      error: 'Canceled via CLI command.',
    });
    writeJobJournal(jobDir, updated);
  }

  const payload = {
    ok: true,
    jobId,
    signaledPid,
    state: 'CANCELED',
  };
  if (jsonFlag) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(
      `Canceled job ${jobId}${signaledPid !== null ? ` (sent SIGTERM to PID ${signaledPid})` : ''}.\n`,
    );
  }
  return EXIT_CODES.OK;
}
