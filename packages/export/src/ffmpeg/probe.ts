import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Fps } from '@video-ai-engine/contracts';
import { runBinary } from './exec.js';

interface RawProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  nb_read_frames?: string;
  duration?: string;
  sample_rate?: string;
  channels?: number;
}

interface RawProbeOutput {
  streams?: RawProbeStream[];
  format?: {
    duration?: string;
    size?: string;
  };
}

export interface ProbeExpectation {
  readonly expectedFrames: number;
  readonly expectedWidth: number;
  readonly expectedHeight: number;
  readonly expectedFps: Fps;
  readonly expectedAudioSampleRate?: number;
  readonly maxDurationSkewSec?: number;
}

export interface ProbeVerification {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly videoCodec: string | null;
  readonly audioCodec: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly frameCount: number | null;
  readonly videoDurationSec: number | null;
  readonly audioDurationSec: number | null;
  readonly sampleRate: number | null;
  readonly channels: number | null;
  readonly decodedFirstAndLast: boolean;
}

export async function probeFfprobeVersion(): Promise<{
  readonly available: boolean;
  readonly version: string | null;
}> {
  try {
    const res = await runBinary('ffprobe', ['-version'], { timeoutMs: 5000 });
    if (res.code !== 0) return { available: false, version: null };
    return { available: true, version: res.stdout.split('\n')[0]?.trim() ?? null };
  } catch {
    return { available: false, version: null };
  }
}

export async function verifyMp4(
  mp4Path: string,
  expectation: ProbeExpectation,
): Promise<ProbeVerification> {
  const absPath = realpathSync(resolve(mp4Path));
  const res = await runBinary(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      '-threads',
      '4',
      '-count_frames',
      absPath,
    ],
    // Counting frames decodes the whole stream, including long-form exports.
    { timeoutMs: Math.min(1_800_000, Math.max(30_000, expectation.expectedFrames * 10)) },
  );

  if (res.code !== 0) {
    return {
      ok: false,
      errors: [`ffprobe failed (${res.code}): ${res.stderr.trim()}`],
      videoCodec: null,
      audioCodec: null,
      width: null,
      height: null,
      frameCount: null,
      videoDurationSec: null,
      audioDurationSec: null,
      sampleRate: null,
      channels: null,
      decodedFirstAndLast: false,
    };
  }

  const parsed = JSON.parse(res.stdout) as RawProbeOutput;
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const errors: string[] = [];

  if (!video) errors.push('Missing video stream');
  if (!audio) errors.push('Missing audio stream');

  const frameCount = video?.nb_read_frames !== undefined ? Number(video.nb_read_frames) : null;
  const videoDurationSec = video?.duration !== undefined ? Number(video.duration) : null;
  const audioDurationSec = audio?.duration !== undefined ? Number(audio.duration) : null;
  const sampleRate = audio?.sample_rate !== undefined ? Number(audio.sample_rate) : null;
  const expectedAudioSr = expectation.expectedAudioSampleRate ?? 48000;
  // Default AAC priming tolerance: 1 output frame + 0.05s codec framing overhead
  const maxSkew = expectation.maxDurationSkewSec ?? 1 / expectation.expectedFps + 0.05;

  if (video) {
    if (video.codec_name !== 'h264') {
      errors.push(`Expected video codec h264, got ${video.codec_name ?? 'unknown'}`);
    }
    if (video.width !== expectation.expectedWidth || video.height !== expectation.expectedHeight) {
      errors.push(
        `Expected ${expectation.expectedWidth}x${expectation.expectedHeight}, got ${video.width ?? '?'}x${video.height ?? '?'}`,
      );
    }
    if (frameCount !== expectation.expectedFrames) {
      errors.push(`Expected ${expectation.expectedFrames} frames, got ${frameCount ?? 'unknown'}`);
    }
  }

  if (audio) {
    if (audio.codec_name !== 'aac') {
      errors.push(`Expected audio codec aac, got ${audio.codec_name ?? 'unknown'}`);
    }
    if (sampleRate !== expectedAudioSr) {
      errors.push(`Expected audio sample rate ${expectedAudioSr}, got ${sampleRate ?? 'unknown'}`);
    }
  }

  if (videoDurationSec !== null && audioDurationSec !== null) {
    const skew = Math.abs(videoDurationSec - audioDurationSec);
    if (skew > maxSkew) {
      errors.push(
        `A/V duration skew ${skew.toFixed(4)}s exceeds tolerance ${maxSkew.toFixed(4)}s`,
      );
    }
  }

  // Decode first frame and last frame to confirm bitstream integrity.
  const firstFrameRes = await runBinary(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-i', absPath, '-frames:v', '1', '-f', 'null', '-'],
    { timeoutMs: 15_000 },
  );
  const lastFrameRes = await runBinary(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-sseof',
      '-0.1',
      '-i',
      absPath,
      '-frames:v',
      '1',
      '-f',
      'null',
      '-',
    ],
    { timeoutMs: 15_000 },
  );
  const decodedFirstAndLast = firstFrameRes.code === 0 && lastFrameRes.code === 0;
  if (!decodedFirstAndLast) {
    errors.push('Failed decoding first or last frame');
  }

  return {
    ok: errors.length === 0,
    errors,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    frameCount,
    videoDurationSec,
    audioDurationSec,
    sampleRate,
    channels: audio?.channels ?? null,
    decodedFirstAndLast,
  };
}
