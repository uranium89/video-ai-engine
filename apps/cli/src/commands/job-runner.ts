import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { loadPacks } from '@video-ai-engine/catalog';
import { readCutout, type CutoutSkin } from '@video-ai-engine/asset-builder';
import {
  canonicalJsonStringify,
  EXIT_CODES,
  validateProjectLockSchema,
  type ExitCode,
  type ProjectLock,
  type RendererBackend,
} from '@video-ai-engine/contracts';
import {
  acquireJobLock,
  buildRenderNotices,
  checkDiskSpaceForFrames,
  CHUNKS_DIRNAME,
  commitChunk,
  computeChunkRanges,
  computeJobKey,
  detectFfmpegCapabilities,
  encodeFramesToMp4,
  JobOwnershipError,
  materializeFramesDir,
  medianNumber,
  readJobJournal,
  transitionJobState,
  verifyCommittedChunks,
  verifyMp4,
  writeJobJournal,
  type JobJournal,
  type NoticeRightsRecord,
  type RenderReceipt,
  type VideoEncoder,
} from '@video-ai-engine/export';
import { captureBatches } from './capture-batches.js';
import { presenterRuntime, PixiRenderWorker, RenderWorkerError } from '@video-ai-engine/renderer/worker/render-worker.js';
import {
  decodeMonoWav,
  mixMonoToStereoWav,
  renderSrt,
  type PlacedAudioClip,
} from '@video-ai-engine/speech';
import { frameToSampleFloor, totalSamplesForFrames } from '@video-ai-engine/timeline';

export interface LoadVerifiedLockResult {
  readonly ok: true;
  readonly lock: ProjectLock;
  readonly assetFiles: Record<string, string>;
  readonly skins: Record<string, CutoutSkin>;
  readonly rightsRecords: NoticeRightsRecord[];
}

export interface LoadVerifiedLockError {
  readonly ok: false;
  readonly exitCode: ExitCode;
  readonly code: string;
  readonly message: string;
}

export function loadAndVerifyLock(
  lockPath: string,
  packDirs: readonly string[],
): LoadVerifiedLockResult | LoadVerifiedLockError {
  const absLock = resolve(lockPath);
  if (!existsSync(absLock)) {
    return {
      ok: false,
      exitCode: EXIT_CODES.VALIDATION,
      code: 'INTEGRITY_FAILED',
      message: `Lock file not found: ${absLock}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absLock, 'utf8'));
  } catch (err: unknown) {
    return {
      ok: false,
      exitCode: EXIT_CODES.VALIDATION,
      code: 'INTEGRITY_FAILED',
      message: `Invalid JSON in lock file: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const schemaReport = validateProjectLockSchema(parsed);
  if (!schemaReport.valid) {
    return {
      ok: false,
      exitCode: EXIT_CODES.VALIDATION,
      code: 'INTEGRITY_FAILED',
      message: schemaReport.errors.map((e) => `${e.path ?? '/'}: ${e.message}`).join('; '),
    };
  }

  const lock = parsed as ProjectLock;
  // Recompute lockHash over everything except lockHash itself to detect tampering.
  const withoutHash: Record<string, unknown> = { ...(lock as unknown as Record<string, unknown>) };
  delete withoutHash['lockHash'];
  const recomputedHash = createHash('sha256')
    .update(canonicalJsonStringify(withoutHash), 'utf8')
    .digest('hex');
  if (recomputedHash !== lock.lockHash) {
    return {
      ok: false,
      exitCode: EXIT_CODES.VALIDATION,
      code: 'INTEGRITY_FAILED',
      message: `Lock hash mismatch: expected ${lock.lockHash}, computed ${recomputedHash}.`,
    };
  }

  const loaded = loadPacks(packDirs.map((d) => resolve(d)));
  if (!loaded.ok) {
    return {
      ok: false,
      exitCode: EXIT_CODES.VALIDATION,
      code: 'UNKNOWN_ASSET',
      message: loaded.errors.map((e) => e.message).join('; '),
    };
  }

  const assetFiles: Record<string, string> = {};
  const skins: Record<string, CutoutSkin> = {};
  const rightsRecords: NoticeRightsRecord[] = [];
  for (const asset of lock.assets) {
    const entry = loaded.registry.resolve(asset.ref);
    if (!entry) {
      return {
        ok: false,
        exitCode: EXIT_CODES.VALIDATION,
        code: 'UNKNOWN_ASSET',
        message: `Locked asset "${asset.ref}" not found in provided pack(s).`,
      };
    }
    const filePath = entry.distFilePath;
    if (!filePath || !existsSync(filePath)) {
      return {
        ok: false,
        exitCode: EXIT_CODES.VALIDATION,
        code: 'UNKNOWN_ASSET',
        message: `Locked asset "${asset.ref}" is missing its built dist file.`,
      };
    }
    const stat = statSync(filePath);
    const sha = createHash('sha256').update(readFileSync(filePath)).digest('hex');
    if (sha !== asset.sha256 || stat.size !== asset.bytes || entry.asset.kind !== asset.kind ||
        entry.asset.rightsId !== asset.rightsId) {
      return {
        ok: false,
        exitCode: EXIT_CODES.VALIDATION,
        code: 'INTEGRITY_FAILED',
        message: `Asset integrity mismatch for "${asset.ref}".`,
      };
    }
    const cutout = entry.asset.tags.includes('cutout-v1');
    if (asset.kind === 'character' && (cutout || filePath.endsWith('.json'))) {
      try {
        if (!cutout || !filePath.endsWith('.json')) throw new Error('Expected a cutout-v1 descriptor');
        if (entry.asset.skeleton !== asset.skeleton) throw new Error('Skeleton differs from lock');
        const {skin, files} = readCutout(join(entry.packRoot, 'dist'), filePath, asset.ref, asset.skeleton);
        skins[asset.ref] = skin;
        Object.assign(assetFiles, files);
      } catch (error: unknown) {
        return {
          ok: false,
          exitCode: EXIT_CODES.VALIDATION,
          code: 'INTEGRITY_FAILED',
          message: `Cannot load ${asset.ref}: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    } else if (filePath.endsWith('.png')) {
      assetFiles[asset.ref] = filePath;
    }
    rightsRecords.push({
      packId: entry.packId,
      packVersion: entry.packVersion,
      rightsId: entry.rights.id,
      origin: entry.rights.origin,
      creator: entry.rights.creator,
      license: entry.rights.license,
      commercialVideo: entry.rights.commercialVideo,
      redistributeSource: entry.rights.redistributeSource,
      redistributeRuntime: entry.rights.redistributeRuntime,
      ...(entry.rights.attribution ? { attribution: entry.rights.attribution } : {}),
    });
  }

  return { ok: true, lock, assetFiles, skins, rightsRecords };
}

function buildSpeechCacheHashIndex(absCache: string): Map<string, string> {
  const index = new Map<string, string>();
  if (!existsSync(absCache)) return index;

  for (const name of readdirSync(absCache)) {
    if (!name.endsWith('.json')) continue;
    const base = name.slice(0, -5);
    const wavPath = join(absCache, `${base}.wav`);
    if (!existsSync(wavPath)) continue;
    try {
      const meta = JSON.parse(readFileSync(join(absCache, name), 'utf8')) as {
        pcmHash?: unknown;
      };
      if (typeof meta.pcmHash === 'string' && meta.pcmHash.length > 0 && !index.has(meta.pcmHash)) {
        index.set(meta.pcmHash, wavPath);
      }
    } catch {
      // Ignore unrelated or corrupt JSON files in the cache directory.
    }
  }
  return index;
}

export function loadOfflineAudioAndSrt(
  lock: ProjectLock,
  cacheDir: string,
): { readonly wav: Uint8Array; readonly srt: string; readonly totalSamples: number } {
  const placedClips: PlacedAudioClip[] = [];
  const totalSamples = totalSamplesForFrames(lock.totalFrames, lock.profile.fps);
  const absCache = resolve(cacheDir);
  const sceneStartById = new Map<string, number>();
  for (const scene of lock.scenes) {
    sceneStartById.set(scene.id, scene.globalStartFrame);
  }
  let hashIndex: Map<string, string> | null = null;

  for (const sp of lock.speech) {
    const directCandidates = [
      join(absCache, `${sp.key}.wav`),
      join(absCache, `${sp.pcmHash}.wav`),
    ];
    let resolvedPath = directCandidates.find((p) => existsSync(p)) ?? null;
    if (resolvedPath === null) {
      // FrozenSpeechCache stores WAVs by request cacheKey with pcmHash in sibling JSON metadata.
      hashIndex ??= buildSpeechCacheHashIndex(absCache);
      resolvedPath = hashIndex.get(sp.pcmHash) ?? null;
    }
    if (resolvedPath === null) {
      throw new Error(
        `Missing cached speech audio for "${sp.key}" (pcmHash ${sp.pcmHash}) in ${absCache}. Run "prepare" first or pass --cache-dir.`,
      );
    }

    const resolvedWav = readFileSync(resolvedPath);
    const actualHash = createHash('sha256').update(resolvedWav).digest('hex');
    if (actualHash !== sp.pcmHash) {
      throw new Error(
        `Cached speech audio hash mismatch for "${sp.key}": expected ${sp.pcmHash}, got ${actualHash}.`,
      );
    }

    const decoded = decodeMonoWav(resolvedWav);
    const sceneId = sp.key.split(':')[0] ?? '';
    const sceneGlobalStart = sceneStartById.get(sceneId) ?? 0;
    const globalStartFrame = sceneGlobalStart + sp.startFrame;
    const startSample = frameToSampleFloor(globalStartFrame, lock.profile.fps);
    placedClips.push({ startSample, samples: decoded.samples });
  }

  const wav = mixMonoToStereoWav(placedClips, totalSamples);
  const allCues = lock.scenes.flatMap((scene) =>
    scene.captions.map((c) => ({
      startFrame: scene.globalStartFrame + c.startFrame,
      endFrame: scene.globalStartFrame + c.endFrame,
      text: c.text,
    })),
  );
  const srt = renderSrt(allCues, lock.profile.fps, { strict: false });
  return { wav, srt, totalSamples };
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(2));
}

export interface ExecuteJobOptions {
  readonly lockPath: string;
  readonly packDirs: readonly string[];
  readonly outDir: string;
  readonly cacheDir: string;
  readonly jobsDir: string;
  readonly requestedBackend: RendererBackend;
  readonly allowFallback: boolean;
  readonly requestedEncoder: 'auto' | VideoEncoder;
  readonly chunkFrames: number;
  readonly cleanupFrames: boolean;
  readonly resumeJobId?: string;
  readonly jsonFlag: boolean;
  readonly signal?: AbortSignal;
}

export async function executeRenderJob(opts: ExecuteJobOptions): Promise<ExitCode> {
  const startWall = performance.now();
  const verified = loadAndVerifyLock(opts.lockPath, opts.packDirs);
  if (!verified.ok) {
    process.stderr.write(
      `${JSON.stringify({ code: verified.code, message: verified.message })}\n`,
    );
    return verified.exitCode;
  }
  const { lock, assetFiles } = verified;

  const ffmpegCaps = await detectFfmpegCapabilities();
  if (!ffmpegCaps.available || !ffmpegCaps.hasAac) {
    process.stderr.write(
      `${JSON.stringify({ code: 'BACKEND_UNAVAILABLE', message: 'FFmpeg with AAC encoder is required.' })}\n`,
    );
    return EXIT_CODES.MISSING_DEPENDENCY;
  }
  const encoder: VideoEncoder | null =
    opts.requestedEncoder === 'auto'
      ? ffmpegCaps.hasVideoToolboxH264
        ? 'h264_videotoolbox'
        : ffmpegCaps.hasLibx264
          ? 'libx264'
          : null
      : opts.requestedEncoder === 'h264_videotoolbox' && ffmpegCaps.hasVideoToolboxH264
        ? 'h264_videotoolbox'
        : opts.requestedEncoder === 'libx264' && ffmpegCaps.hasLibx264
          ? 'libx264'
          : null;

  if (encoder === null) {
    process.stderr.write(
      `${JSON.stringify({ code: 'BACKEND_UNAVAILABLE', message: `Requested encoder "${opts.requestedEncoder}" is not available.` })}\n`,
    );
    return EXIT_CODES.MISSING_DEPENDENCY;
  }

  const worker = new PixiRenderWorker();
  const workers = [worker];
  let input: PassThrough | undefined;
  let encoding: Promise<string[]> | undefined;
  const legacy = process.env.VIDEO_RENDER_LEGACY === '1';
  let lockHandle: ReturnType<typeof acquireJobLock> | null = null;
  let journal: JobJournal | null = null;
  let jobDir = '';
  let pendingOutput: string | undefined;

  const abortController = new AbortController();
  const forwardAbort = (): void => abortController.abort();
  if (opts.signal?.aborted) abortController.abort();
  opts.signal?.addEventListener('abort', forwardAbort, { once: true });
  const onSigInt = (): void => abortController.abort();
  const onSigTerm = (): void => abortController.abort();
  process.once('SIGINT', onSigInt);
  process.once('SIGTERM', onSigTerm);

  try {
    abortController.signal.throwIfAborted();
    const workerOptions = {
      lock,
      assetFiles,
      skins: verified.skins,
      requestedBackend: opts.requestedBackend,
      allowFallback: opts.allowFallback,
    };
    const backendReceipt = await worker.open(workerOptions);

    const rigRuntime = presenterRuntime(verified.skins);
    const jobKey = computeJobKey({
      ...(rigRuntime && { rigRuntime }),
      ...(!legacy && process.platform === 'darwin' && opts.requestedBackend === 'webgl'
        ? { adapter: backendReceipt.adapter } : {}),
      lockHash: lock.lockHash,
      profile: lock.profile,
      requestedBackend: opts.requestedBackend,
      resolvedBackend: backendReceipt.resolvedBackend,
      encoder,
      browserVersion: backendReceipt.browserVersion,
      pixiVersion: backendReceipt.pixiVersion,
      chunkFrames: opts.chunkFrames,
    });
    if (opts.resumeJobId && opts.resumeJobId !== jobKey) {
      throw new Error('Render configuration changed. For older jobs retry with VIDEO_RENDER_LEGACY=1.');
    }
    jobDir = join(resolve(opts.jobsDir), jobKey);
    lockHandle = acquireJobLock(jobDir, jobKey);

    const existingJournal = readJobJournal(jobDir);
    const now = new Date().toISOString();
    if (existingJournal !== null) {
      if (existingJournal.lockHash !== lock.lockHash) {
        throw new Error(
          `Job ${jobKey} lockHash mismatch (expected ${existingJournal.lockHash}, got ${lock.lockHash}).`,
        );
      }
      if (existingJournal.resolvedBackend !== backendReceipt.resolvedBackend) {
        throw new Error(
          `Job ${jobKey} backend mismatch (locked ${existingJournal.resolvedBackend}, got ${backendReceipt.resolvedBackend}).`,
        );
      }
      const nextAttemptId = existingJournal.attempts.length + 1;
      const baseState =
        existingJournal.state === 'COMPLETE' ? existingJournal : existingJournal;
      journal = {
        ...baseState,
        state: existingJournal.state === 'CANCELED' || existingJournal.state === 'FAILED'
          ? 'PREPARING'
          : baseState.state,
        attempts: [
          ...baseState.attempts,
          {
            attemptId: nextAttemptId,
            pid: process.pid,
            startedAt: now,
            state: 'PREPARING',
          },
        ],
      };
    } else {
      journal = {
        schemaVersion: 1,
        jobKey,
        lockHash: lock.lockHash,
        lockPath: resolve(opts.lockPath),
        packDirs: opts.packDirs.map((d) => resolve(d)),
        outDir: resolve(opts.outDir),
        cacheDir: resolve(opts.cacheDir),
        projectId: lock.projectId,
        totalFrames: lock.totalFrames,
        totalSamples: lock.totalSamples,
        profile: lock.profile,
        requestedBackend: opts.requestedBackend,
        resolvedBackend: backendReceipt.resolvedBackend,
        encoder,
        browserVersion: backendReceipt.browserVersion,
        pixiVersion: backendReceipt.pixiVersion,
        chunkFrames: opts.chunkFrames,
        state: 'PREPARING',
        completedFrames: 0,
        committedChunkIds: [],
        createdAt: now,
        updatedAt: now,
        attempts: [
          {
            attemptId: 1,
            pid: process.pid,
            startedAt: now,
            state: 'PREPARING',
          },
        ],
      };
    }
    writeJobJournal(jobDir, journal);

    // Verify existing committed chunks and clean leftover staging dirs (BR-M4-003).
    const chunkCheck = verifyCommittedChunks(jobDir, jobKey, lock.totalFrames, opts.chunkFrames);
    const validIds = chunkCheck.validRanges.map((r) => r.id);
    const chunksReused = chunkCheck.validRanges.length;
    const sampleBytes = [...chunkCheck.sampleFrameBytes];

    journal = transitionJobState(journal, 'RENDERING', {
      completedFrames: chunkCheck.completedFrames,
      committedChunkIds: validIds,
    });
    writeJobJournal(jobDir, journal);

    const captureTimes: number[] = [];
    let chunksCommitted = 0;

    const defaultWorkers = process.platform === 'darwin' && opts.requestedBackend === 'webgl' ? 4 : 1;
    const limit = legacy ? 1 : Number(process.env.VIDEO_RENDER_WORKERS ?? defaultWorkers);
    if (![1, 2, 4, 8].includes(limit)) {
      throw new Error('VIDEO_RENDER_WORKERS must be 1, 2, 4 or 8.');
    }
    const count = Math.min(limit, opts.chunkFrames, Math.max(1, lock.totalFrames - chunkCheck.completedFrames));
    while (workers.length < count) workers.push(new PixiRenderWorker());
    const opened = await Promise.allSettled(workers.slice(1).map((extra) => extra.open(workerOptions)));
    for (const result of opened) {
      if (result.status === 'rejected') throw result.reason;
      const info = result.value;
      if (info.resolvedBackend !== backendReceipt.resolvedBackend || info.adapter !== backendReceipt.adapter) {
        throw new RenderWorkerError('BACKEND_UNAVAILABLE', 'Workers resolved different rendering devices.');
      }
    }

    // Stage final export directory atomically (BR-M4-005).
    const outAbs = resolve(opts.outDir);
    const stagingOut = `${outAbs}.staging.${process.pid}`;
    rmSync(stagingOut, { recursive: true, force: true });
    mkdirSync(stagingOut, { recursive: true });
    pendingOutput = stagingOut;

    const { wav, srt, totalSamples } = loadOfflineAudioAndSrt(lock, opts.cacheDir);
    const mixWavPath = join(stagingOut, 'mix.wav');
    const srtPath = join(stagingOut, 'captions.srt');
    writeFileSync(mixWavPath, wav);
    writeFileSync(srtPath, srt, 'utf8');

    const materializedFramesDir = join(stagingOut, 'frames');
    const mp4Path = join(stagingOut, 'output.mp4');
    const encodeOptions = {
      framesDir: materializedFramesDir,
      audioWavPath: mixWavPath,
      outputPath: mp4Path,
      fps: lock.profile.fps,
      width: lock.profile.width,
      height: lock.profile.height,
      encoder,
      signal: abortController.signal,
      timeoutMs: 300_000,
    };
    const streamStopped = new AbortController();
    const drainSignal = AbortSignal.any([abortController.signal, streamStopped.signal]);
    // Resume reads the full verified sequence, including chunks from earlier attempts.
    if (!legacy && chunksReused === 0) {
      input = new PassThrough({ highWaterMark: 4 * 1024 * 1024 });
      encoding = encodeFramesToMp4({
        ...encodeOptions, input, timeoutMs: Math.min(2_147_483_647, 300_000 + lock.totalFrames * 1000),
      });
      const stream = input;
      stream.once('close', () => streamStopped.abort());
      void encoding.catch(() => stream.destroy());
    }

    for (const range of chunkCheck.missingRanges) {
      if (abortController.signal.aborted) {
        throw new RenderWorkerError('CANCELED', 'Render canceled by user signal.');
      }

      const chunkFramesBuf: { frame: number; png: Buffer }[] = [];
      for await (const batch of captureBatches(workers, range, abortController.signal)) {
        for (const { frame, png, captureMs } of batch) {
          chunkFramesBuf.push({ frame, png });
          captureTimes.push(captureMs);
          if (sampleBytes.length < 30) sampleBytes.push(png.length);
          if (!input) continue;
          if (input.destroyed) {
            await encoding;
            throw new Error('FFmpeg closed the frame stream early.');
          }
          if (!input.write(png)) await once(input, 'drain', { signal: drainSignal });
        }
      }

      commitChunk(jobDir, jobKey, range, chunkFramesBuf);
      chunksCommitted++;
      validIds.push(range.id);

      const totalCompleted =
        chunkCheck.completedFrames +
        chunksCommitted * opts.chunkFrames >
        lock.totalFrames
          ? lock.totalFrames
          : Math.min(
              lock.totalFrames,
              validIds.reduce((sum, id) => {
                const [sStr, eStr] = id.split('-');
                return sum + (Number(eStr) - Number(sStr) + 1);
              }, 0),
            );

      journal = transitionJobState(journal, 'RENDERING', {
        completedFrames: totalCompleted,
        committedChunkIds: [...validIds].sort(),
      });
      writeJobJournal(jobDir, journal);

      // Run disk space preflight after first chunk sample if more chunks remain (BR-M4-005).
      const remainingFrames = lock.totalFrames - totalCompleted;
      if (remainingFrames > 0 && chunksCommitted === 1) {
        const disk = checkDiskSpaceForFrames(jobDir, remainingFrames, sampleBytes);
        if (!disk.ok) {
          throw new Error(
            `RESOURCE_LIMIT: Insufficient disk space. Required ${Math.round(disk.requiredBytes / 1024 / 1024)} MiB (includes 20% safety margin), available ${Math.round(disk.availableBytes / 1024 / 1024)} MiB.`,
          );
        }
      }
    }

    input?.end();
    // Worker no longer needed once all chunks are committed.
    await Promise.all(workers.map((renderer) => renderer.close()));

    if (abortController.signal.aborted) {
      throw new RenderWorkerError('CANCELED', 'Render canceled before mixing.');
    }

    // Finalize the audio and encoder stages after the last checkpoint.
    journal = transitionJobState(journal, 'MIXING');
    writeJobJournal(jobDir, journal);
    journal = transitionJobState(journal, 'ENCODING');
    writeJobJournal(jobDir, journal);
    const allRanges = computeChunkRanges(lock.totalFrames, opts.chunkFrames);
    if (!encoding) {
      materializeFramesDir(jobDir, allRanges, materializedFramesDir);
    }
    const ffmpegArgs = await (encoding ?? encodeFramesToMp4(encodeOptions));

    // VERIFYING
    journal = transitionJobState(journal, 'VERIFYING');
    writeJobJournal(jobDir, journal);
    const probe = await verifyMp4(mp4Path, {
      expectedFrames: lock.totalFrames,
      expectedWidth: lock.profile.width,
      expectedHeight: lock.profile.height,
      expectedFps: lock.profile.fps,
      expectedAudioSampleRate: 48000,
    });

    const receipt: RenderReceipt = {
      timestamp: new Date().toISOString(),
      jobKey,
      lockHash: lock.lockHash,
      compilerVersion: lock.compilerVersion,
      templateVersion: lock.templateVersion,
      projectId: lock.projectId,
      profile: lock.profile,
      frames: lock.totalFrames,
      audioSamples: totalSamples,
      chunkFrames: opts.chunkFrames,
      chunksCommitted,
      chunksReused,
      backend: backendReceipt,
      encoder,
      renderMetrics: {
        p50CaptureMs: percentile(captureTimes, 50),
        p95CaptureMs: percentile(captureTimes, 95),
        totalWallMs: Number((performance.now() - startWall).toFixed(2)),
        peakRssBytes: process.memoryUsage().rss,
        medianPngBytes: medianNumber(sampleBytes),
      },
      ffmpegArgs,
      probe,
    };
    writeFileSync(join(stagingOut, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
    const notices = buildRenderNotices({
      projectId: lock.projectId,
      lockHash: lock.lockHash,
      rights: verified.rightsRecords,
    });
    writeFileSync(join(stagingOut, 'NOTICES.txt'), notices.text, 'utf8');

    // Remove hardlinked/copied frames view inside final output dir before atomic commit.
    rmSync(materializedFramesDir, { recursive: true, force: true });

    if (!probe.ok) {
      journal = transitionJobState(journal, 'FAILED', {
        error: `FFprobe verification failed: ${probe.errors.join('; ')}`,
      });
      writeJobJournal(jobDir, journal);
      rmSync(stagingOut, { recursive: true, force: true });
      process.stderr.write(`${JSON.stringify(receipt, null, 2)}\n`);
      return EXIT_CODES.VERIFY_FAILURE;
    }

    // Atomic final commit: rename staging directory -> outDir.
    if (existsSync(outAbs)) {
      rmSync(outAbs, { recursive: true, force: true });
    }
    renameSync(stagingOut, outAbs);
    pendingOutput = undefined;

    journal = transitionJobState(journal, 'COMPLETE', {
      completedFrames: lock.totalFrames,
      committedChunkIds: allRanges.map((r) => r.id),
    });
    writeJobJournal(jobDir, journal);

    if (opts.cleanupFrames) {
      rmSync(join(jobDir, CHUNKS_DIRNAME), { recursive: true, force: true });
    }

    if (opts.jsonFlag) {
      process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    } else {
      process.stdout.write(
        [
          `M4 RENDER COMPLETE`,
          `  Job Key:  ${jobKey}`,
          `  Output:   ${join(outAbs, 'output.mp4')}`,
          `  Frames:   ${lock.totalFrames} (${lock.profile.width}x${lock.profile.height}@${lock.profile.fps}fps)`,
          `  Chunks:   committed=${chunksCommitted} reused=${chunksReused}`,
          `  Backend:  ${backendReceipt.resolvedBackend} (fallback=${String(backendReceipt.isFallback)})`,
          `  Encoder:  ${encoder}`,
          `  Capture:  p50=${receipt.renderMetrics.p50CaptureMs}ms p95=${receipt.renderMetrics.p95CaptureMs}ms`,
          `  Verify:   ok=${String(probe.ok)} frames=${String(probe.frameCount)} sr=${String(probe.sampleRate)}Hz`,
        ].join('\n') + '\n',
      );
    }
    return EXIT_CODES.OK;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const isCanceled =
      abortController.signal.aborted ||
      (err instanceof RenderWorkerError && err.code === 'CANCELED');

    if (journal !== null && jobDir !== '') {
      try {
        journal = transitionJobState(journal, isCanceled ? 'CANCELED' : 'FAILED', {
          error: message,
        });
        writeJobJournal(jobDir, journal);
      } catch {
        // Ignore journal write errors during abort teardown.
      }
    }

    if (isCanceled) {
      process.stderr.write(`${JSON.stringify({ code: 'CANCELED', message: 'Render canceled; committed chunks preserved.' })}\n`);
      return EXIT_CODES.CANCELED;
    }
    if (err instanceof JobOwnershipError) {
      process.stderr.write(`${JSON.stringify({ code: 'RESOURCE_LIMIT', message })}\n`);
      return EXIT_CODES.RENDER_FAILURE;
    }
    if (err instanceof RenderWorkerError && err.code === 'BACKEND_UNAVAILABLE') {
      process.stderr.write(`${JSON.stringify({ code: 'BACKEND_UNAVAILABLE', message })}\n`);
      return EXIT_CODES.MISSING_DEPENDENCY;
    }
    process.stderr.write(`${JSON.stringify({ code: 'RENDER_FAILURE', message })}\n`);
    return EXIT_CODES.RENDER_FAILURE;
  } finally {
    input?.destroy();
    await encoding?.catch(() => undefined);
    opts.signal?.removeEventListener('abort', forwardAbort);
    process.removeListener('SIGINT', onSigInt);
    process.removeListener('SIGTERM', onSigTerm);
    await Promise.all(workers.map((renderer) => renderer.close()));
    lockHandle?.release();
    if (pendingOutput) {
      try {
        rmSync(pendingOutput, { recursive: true, force: true });
      } catch {
        process.stderr.write('Could not remove temporary render output.\n');
      }
    }
  }
}
