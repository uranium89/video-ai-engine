import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  EXIT_CODES,
  parseAndValidateProjectJson,
  type FrozenSpeech,
  type RendererBackend,
} from '@video-ai-engine/contracts';
import { loadPacks } from '@video-ai-engine/catalog';
import { compileProvisionalSlice, validateProjectSemantics } from '@video-ai-engine/compiler';
import {
  detectFfmpegCapabilities,
  encodeFramesToMp4,
  verifyMp4,
  type VideoEncoder,
} from '@video-ai-engine/export';
import { renderSliceFrames } from '@video-ai-engine/renderer/spike/slice-runner.js';
import {
  decodeMonoWav,
  FrozenSpeechCache,
  mixMonoToStereoWav,
  MockSpeechProvider,
  type PlacedAudioClip,
} from '@video-ai-engine/speech';
import { frameToSampleFloor, totalSamplesForFrames } from '@video-ai-engine/timeline';
import { getFlagValue } from './validate.js';

export async function runRenderSliceCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const projectPath = args.find((a) => !a.startsWith('-'));
  const packDir = getFlagValue(args, '--pack') ?? resolve('packs/seed-m1');
  const outDir = resolve(getFlagValue(args, '--out') ?? 'out/m1-slice');
  const cacheDir = resolve(getFlagValue(args, '--cache') ?? '.cache/speech-m1');
  const requestedBackendRaw = getFlagValue(args, '--backend') ?? 'webgl';
  const allowFallback = args.includes('--allow-fallback');

  if (!projectPath) {
    process.stderr.write(
      'Usage: video render-slice <project.json> [--pack <dir>] [--out <dir>] [--backend webgpu|webgl] [--allow-fallback] [--cache <dir>] [--json]\n',
    );
    return EXIT_CODES.VALIDATION;
  }
  if (requestedBackendRaw !== 'webgpu' && requestedBackendRaw !== 'webgl') {
    process.stderr.write(`Invalid --backend "${requestedBackendRaw}". Use "webgpu" or "webgl".\n`);
    return EXIT_CODES.VALIDATION;
  }
  const requestedBackend: RendererBackend = requestedBackendRaw;

  const absProject = resolve(projectPath);
  const raw = readFileSync(absProject, 'utf8');
  const { report: schemaReport, project } = parseAndValidateProjectJson(raw);
  if (!schemaReport.valid || !project) {
    process.stderr.write(`${JSON.stringify(schemaReport, null, 2)}\n`);
    return EXIT_CODES.VALIDATION;
  }

  if (project.autoAudio || project.music || project.scenes.some(scene => scene.music || scene.sfx?.length)) {
    process.stderr.write('Audio requires video lock followed by video render.\n');
    return EXIT_CODES.VALIDATION;
  }
  if (project.scenes.some(scene => scene.props?.length)) {
    process.stderr.write('Standalone props require video lock followed by video render.\n');
    return EXIT_CODES.VALIDATION;
  }

  const loaded = loadPacks([packDir]);
  if (!loaded.ok) {
    process.stderr.write(`${JSON.stringify({ ok: false, errors: loaded.errors }, null, 2)}\n`);
    return EXIT_CODES.VALIDATION;
  }

  // Prepare offline mock speech into immutable content-addressed cache (Issue 012).
  const speechCache = new FrozenSpeechCache(cacheDir);
  const mockProvider = new MockSpeechProvider();
  const preparedSpeech: Record<string, FrozenSpeech> = {};
  const placedClips: PlacedAudioClip[] = [];
  let sceneStartFrame = 0;

  for (const scene of project.scenes) {
    for (let spi = 0; spi < scene.speech.length; spi++) {
      const sp = scene.speech[spi];
      if (sp === undefined) continue;
      const entry = speechCache.prepareMock(
        {
          voice: sp.voice,
          locale: sp.locale,
          text: sp.text,
          lipSync: sp.lipSync,
        },
        mockProvider,
      );
      preparedSpeech[`${scene.id}:${spi}`] = entry.metadata;
      const decoded = decodeMonoWav(entry.wavBytes);
      const startSample = frameToSampleFloor(
        sceneStartFrame + sp.startFrame,
        project.profile.fps,
      );
      placedClips.push({ startSample, samples: decoded.samples });
    }
    sceneStartFrame += scene.durationFrames;
  }

  // Full semantic validation including prepared speech fit (Issue 009).
  const semanticReport = validateProjectSemantics(project, loaded.registry, {
    preparedSpeech,
  });
  if (!semanticReport.valid) {
    process.stderr.write(`${JSON.stringify(semanticReport, null, 2)}\n`);
    return EXIT_CODES.VALIDATION;
  }

  // Provisional compile plan (Issue 013; replaced by canonical lock in Issue 019).
  const compiled = compileProvisionalSlice(project, loaded.registry, preparedSpeech);

  // Stage outputs before atomic commit.
  const stagingDir = `${outDir}.staging.${process.pid}`;
  const framesDir = join(stagingDir, 'frames');
  const mixWavPath = join(stagingDir, 'mix.wav');
  const mp4Path = join(stagingDir, 'output.mp4');
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  try {
    // 1. Render frames with Pixi v8 stage (Issue 010).
    const renderResult = await renderSliceFrames({
      plan: compiled,
      assetFiles: compiled.assetFiles,
      framesDir,
      requestedBackend,
      allowFallback,
    });

    // 2. Mix exact-length 48 kHz stereo PCM audio.
    const totalSamples = totalSamplesForFrames(compiled.totalFrames, compiled.profile.fps);
    const mixedWav = mixMonoToStereoWav(placedClips, totalSamples);
    writeFileSync(mixWavPath, mixedWav);

    // 3. Detect FFmpeg encoder explicitly.
    const ffmpegCaps = await detectFfmpegCapabilities();
    if (!ffmpegCaps.available || !ffmpegCaps.hasAac) {
      throw new Error('MISSING_DEPENDENCY: FFmpeg with AAC encoder is required.');
    }
    const encoder: VideoEncoder | null = ffmpegCaps.hasVideoToolboxH264
      ? 'h264_videotoolbox'
      : ffmpegCaps.hasLibx264
        ? 'libx264'
        : null;
    if (encoder === null) {
      throw new Error('MISSING_DEPENDENCY: Neither h264_videotoolbox nor libx264 available.');
    }

    // 4. Encode MP4.
    const ffmpegArgs = await encodeFramesToMp4({
      framesDir,
      audioWavPath: mixWavPath,
      outputPath: mp4Path,
      fps: compiled.profile.fps,
      width: compiled.profile.width,
      height: compiled.profile.height,
      encoder,
    });

    // 5. Verify with FFprobe.
    const probe = await verifyMp4(mp4Path, {
      expectedFrames: compiled.totalFrames,
      expectedWidth: compiled.profile.width,
      expectedHeight: compiled.profile.height,
      expectedFps: compiled.profile.fps,
      expectedAudioSampleRate: 48000,
    });

    const receipt = {
      timestamp: new Date().toISOString(),
      provisional: compiled.provisional,
      compilerVersion: compiled.compilerVersion,
      contentHash: compiled.contentHash,
      projectId: compiled.projectId,
      profile: compiled.profile,
      frames: compiled.totalFrames,
      audioSamples: totalSamples,
      backend: renderResult.backend,
      renderMetrics: {
        p50CaptureMs: renderResult.p50CaptureMs,
        p95CaptureMs: renderResult.p95CaptureMs,
        totalWallMs: renderResult.totalWallMs,
      },
      encoder,
      ffmpegArgs,
      probe,
    };
    writeFileSync(join(stagingDir, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);

    if (!probe.ok) {
      process.stderr.write(`${JSON.stringify(receipt, null, 2)}\n`);
      return EXIT_CODES.VERIFY_FAILURE;
    }

    // Atomic commit into outDir.
    if (existsSync(outDir)) {
      rmSync(outDir, { recursive: true, force: true });
    }
    renameSync(stagingDir, outDir);

    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    } else {
      process.stdout.write(
        [
          `M1 VERTICAL SLICE COMPLETE (provisional=${String(compiled.provisional)})`,
          `  Output:   ${join(outDir, 'output.mp4')}`,
          `  Frames:   ${compiled.totalFrames} (${compiled.profile.width}x${compiled.profile.height}@${compiled.profile.fps}fps)`,
          `  Backend:  ${renderResult.backend.resolvedBackend} (fallback=${String(renderResult.backend.isFallback)})`,
          `  Encoder:  ${encoder}`,
          `  Capture:  p50=${renderResult.p50CaptureMs}ms p95=${renderResult.p95CaptureMs}ms`,
          `  Verify:   ok=${String(probe.ok)} frames=${String(probe.frameCount)} sr=${String(probe.sampleRate)}Hz`,
        ].join('\n') + '\n',
      );
    }
    return EXIT_CODES.OK;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${JSON.stringify({ code: 'BACKEND_UNAVAILABLE', message })}\n`);
    if (message.startsWith('MISSING_DEPENDENCY:')) {
      return EXIT_CODES.MISSING_DEPENDENCY;
    }
    if (message.startsWith('BACKEND_UNAVAILABLE:')) {
      return EXIT_CODES.MISSING_DEPENDENCY;
    }
    return EXIT_CODES.RENDER_FAILURE;
  }
}
