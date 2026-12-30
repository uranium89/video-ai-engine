import { resolve } from 'node:path';
import { EXIT_CODES } from '@video-ai-engine/contracts';
import { executeRenderJob } from './job-runner.js';
import { getFlagValue } from './validate.js';

export async function runRenderCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const lockPath = args.find((a) => !a.startsWith('-'));
  if (!lockPath) {
    process.stderr.write(
      'Usage: video render <project.lock.json> [--pack <dir>] [--out <dir>] [--jobs-dir <dir>] [--cache-dir <dir>] [--backend webgpu|webgl] [--allow-fallback] [--encoder auto|h264_videotoolbox|libx264] [--chunk-frames 150] [--cleanup-frames] [--json]\n',
    );
    return EXIT_CODES.VALIDATION;
  }

  const packDir = getFlagValue(args, '--pack') ?? resolve('packs/starter');
  const outDir = getFlagValue(args, '--out') ?? 'out/export';
  const jobsDir = getFlagValue(args, '--jobs-dir') ?? '.jobs';
  const cacheDir = getFlagValue(args, '--cache-dir') ?? '.cache/speech';
  const backendRaw = getFlagValue(args, '--backend') ?? 'webgl';
  const encoderRaw = getFlagValue(args, '--encoder') ?? 'auto';
  const chunkFramesRaw = getFlagValue(args, '--chunk-frames') ?? '150';
  const allowFallback = args.includes('--allow-fallback');
  const cleanupFrames = args.includes('--cleanup-frames');

  if (backendRaw !== 'webgpu' && backendRaw !== 'webgl') {
    process.stderr.write(`Invalid --backend "${backendRaw}". Use "webgpu" or "webgl".\n`);
    return EXIT_CODES.VALIDATION;
  }
  if (encoderRaw !== 'auto' && encoderRaw !== 'h264_videotoolbox' && encoderRaw !== 'libx264') {
    process.stderr.write(
      `Invalid --encoder "${encoderRaw}". Use "auto", "h264_videotoolbox", or "libx264".\n`,
    );
    return EXIT_CODES.VALIDATION;
  }
  const chunkFrames = Number(chunkFramesRaw);
  if (!Number.isInteger(chunkFrames) || chunkFrames <= 0) {
    process.stderr.write(`Invalid --chunk-frames "${chunkFramesRaw}". Must be a positive integer.\n`);
    return EXIT_CODES.VALIDATION;
  }

  return executeRenderJob({
    lockPath,
    packDirs: [packDir],
    outDir,
    jobsDir,
    cacheDir,
    requestedBackend: backendRaw,
    allowFallback,
    requestedEncoder: encoderRaw,
    chunkFrames,
    cleanupFrames,
    jsonFlag,
  });
}
