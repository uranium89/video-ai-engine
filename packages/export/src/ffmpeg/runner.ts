import type { Readable } from 'node:stream';
import { existsSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Fps } from '@video-ai-engine/contracts';
import { runBinary } from './exec.js';

export type VideoEncoder = 'h264_videotoolbox' | 'libx264';

export interface EncodeOptions {
  readonly input?: Readable;
  readonly framesDir: string;
  readonly audioWavPath: string;
  readonly outputPath: string;
  readonly fps: Fps;
  readonly width: number;
  readonly height: number;
  readonly encoder: VideoEncoder;
  readonly videoBitrate?: string;
  readonly audioBitrate?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

/**
 * Generates an exact-length 48 kHz stereo 16-bit PCM silent WAV file for offline fixtures.
 * Sample count = floor(totalFrames * 48000 / fps) per docs/ARCHITECTURE.md §7.
 */
export function writeSilentWav(outputPath: string, totalFrames: number, fps: Fps): number {
  const sampleRate = 48000;
  const channels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const sampleCount = Math.floor((totalFrames * sampleRate) / fps);
  const dataBytes = sampleCount * channels * bytesPerSample;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  header.writeUInt16LE(channels * bytesPerSample, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataBytes, 40);

  mkdirSync(dirname(outputPath), { recursive: true });
  const pcm = Buffer.alloc(dataBytes);
  writeFileSync(outputPath, Buffer.concat([header, pcm]));
  return sampleCount;
}

/**
 * Build deterministic FFmpeg argv array without shell concatenation.
 * Explicitly converts RGB PNG sequence to Rec.709 limited-range yuv420p and tags stream.
 * Never uses -shortest to mask timing mismatches.
 */
export function buildEncodeArgs(opts: EncodeOptions, tmpOutputPath: string): string[] {
  if (opts.width % 2 !== 0 || opts.height % 2 !== 0) {
    throw new Error(`Video dimensions must be even, got ${opts.width}x${opts.height}`);
  }

  const framesPattern = opts.input ? 'pipe:0' : join(realpathSync(resolve(opts.framesDir)), '%08d.png');
  const audioPath = realpathSync(resolve(opts.audioWavPath));
  const videoBitrate = opts.videoBitrate ?? '12M';
  const audioBitrate = opts.audioBitrate ?? '192k';

  const encoderArgs: string[] =
    opts.encoder === 'h264_videotoolbox'
      ? ['-c:v', 'h264_videotoolbox', '-b:v', videoBitrate, '-profile:v', 'high']
      : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high'];

  return [
    '-nostdin',
    '-hide_banner',
    '-y',
    '-framerate',
    String(opts.fps),
    ...(opts.input ? ['-f', 'image2pipe', '-c:v', 'png'] : ['-start_number', '0']),
    '-i',
    framesPattern,
    '-i',
    audioPath,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    ...encoderArgs,
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-color_range',
    'tv',
    '-c:a',
    'aac',
    '-b:a',
    audioBitrate,
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    tmpOutputPath,
  ];
}

export async function encodeFramesToMp4(opts: EncodeOptions): Promise<string[]> {
  const outAbs = resolve(opts.outputPath);
  mkdirSync(dirname(outAbs), { recursive: true });
  const tmpOut = `${outAbs}.tmp.mp4`;
  const args = buildEncodeArgs(opts, tmpOut);

  const res = await runBinary('ffmpeg', args, {
    ...(opts.input ? { input: opts.input } : {}),
    timeoutMs: opts.timeoutMs ?? 120_000,
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
  });

  if (res.code !== 0) {
    if (existsSync(tmpOut)) unlinkSync(tmpOut);
    throw new Error(`ffmpeg exited with code ${res.code}: ${res.stderr.trim()}`);
  }

  renameSync(tmpOut, outAbs);
  return args;
}

export async function detectFfmpegCapabilities(): Promise<{
  readonly available: boolean;
  readonly version: string | null;
  readonly configuration: string | null;
  readonly encoders: readonly string[];
  readonly hasVideoToolboxH264: boolean;
  readonly hasLibx264: boolean;
  readonly hasAac: boolean;
}> {
  try {
    const versionRes = await runBinary('ffmpeg', ['-version'], { timeoutMs: 5000 });
    if (versionRes.code !== 0) {
      return {
        available: false,
        version: null,
        configuration: null,
        encoders: [],
        hasVideoToolboxH264: false,
        hasLibx264: false,
        hasAac: false,
      };
    }

    const lines = versionRes.stdout.split('\n');
    const firstLine = lines[0]?.trim() ?? null;
    const configLine = lines.find((l) => l.startsWith('configuration:'))?.trim() ?? null;

    const encRes = await runBinary('ffmpeg', ['-hide_banner', '-encoders'], { timeoutMs: 5000 });
    const wanted = ['h264_videotoolbox', 'libx264', 'libx264rgb', 'aac', 'aac_at'];
    const found: string[] = [];
    for (const name of wanted) {
      const re = new RegExp(`\\b${name}\\b`);
      if (re.test(encRes.stdout)) {
        found.push(name);
      }
    }

    return {
      available: true,
      version: firstLine,
      configuration: configLine,
      encoders: found,
      hasVideoToolboxH264: found.includes('h264_videotoolbox'),
      hasLibx264: found.includes('libx264'),
      hasAac: found.includes('aac'),
    };
  } catch {
    return {
      available: false,
      version: null,
      configuration: null,
      encoders: [],
      hasVideoToolboxH264: false,
      hasLibx264: false,
      hasAac: false,
    };
  }
}
