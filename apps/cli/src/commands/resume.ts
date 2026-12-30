import { join, resolve } from 'node:path';
import { EXIT_CODES } from '@video-ai-engine/contracts';
import { readJobJournal } from '@video-ai-engine/export';
import { executeRenderJob } from './job-runner.js';
import { getFlagValue } from './validate.js';

export async function runResumeCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const jobId = args.find((a) => !a.startsWith('-'));
  if (!jobId) {
    process.stderr.write('Usage: video resume <job-id> [--jobs-dir .jobs] [--cleanup-frames] [--json]\n');
    return EXIT_CODES.VALIDATION;
  }
  const jobsDir = resolve(getFlagValue(args, '--jobs-dir') ?? '.jobs');
  const cleanupFrames = args.includes('--cleanup-frames');
  const jobDir = join(jobsDir, jobId);
  const journal = readJobJournal(jobDir);
  if (journal === null) {
    process.stderr.write(`Job journal not found for "${jobId}" under ${jobsDir}.\n`);
    return EXIT_CODES.VALIDATION;
  }

  return executeRenderJob({
    lockPath: journal.lockPath,
    packDirs: journal.packDirs,
    outDir: journal.outDir,
    jobsDir,
    cacheDir: journal.cacheDir,
    requestedBackend: journal.requestedBackend,
    allowFallback: journal.requestedBackend !== journal.resolvedBackend,
    requestedEncoder: journal.encoder,
    chunkFrames: journal.chunkFrames,
    cleanupFrames,
    resumeJobId: jobId,
    jsonFlag,
  });
}
