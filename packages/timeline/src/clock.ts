import type { Fps, Frame } from '@video-ai-engine/contracts';

export const AUDIO_SAMPLE_RATE = 48_000;
export const AUDIO_SAMPLE_RATE_BIGINT = 48_000n;
export const TICKS_PER_SECOND_BIGINT = 10_000_000n;

function assertNonNegativeSafeInt(value: number, name: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${value}`);
  }
  return BigInt(value);
}

function assertValidFps(fps: Fps): bigint {
  if (fps !== 24 && fps !== 30 && fps !== 60) {
    throw new RangeError(`fps must be 24, 30, or 60, got ${String(fps)}`);
  }
  return BigInt(fps);
}

function assertSafeResult(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < 0n) {
    throw new RangeError(`${label} out of safe integer bounds: ${value.toString()}`);
  }
  return Number(value);
}

/**
 * Starting sample index for frame `f` at `fps`: floor(f * 48000 / fps).
 * Traces to BR-M1-002 (docs/ARCHITECTURE.md §7).
 */
export function frameToSampleFloor(frame: Frame, fps: Fps): number {
  const f = assertNonNegativeSafeInt(frame, 'frame');
  const fpsBig = assertValidFps(fps);
  return assertSafeResult((f * AUDIO_SAMPLE_RATE_BIGINT) / fpsBig, 'frameToSampleFloor');
}

/**
 * Total audio sample count for `totalFrames` at `fps`: floor(totalFrames * 48000 / fps).
 * Traces to BR-M1-002 and BR-M1-008.
 */
export function totalSamplesForFrames(totalFrames: Frame, fps: Fps): number {
  return frameToSampleFloor(totalFrames, fps);
}

/**
 * Convert Azure 100ns ticks to audio sample offset using half-away-from-zero rounding:
 * round(ticks * 48000 / 10_000_000). Traces to BR-M1-002.
 */
export function ticksToSampleRound(ticks: number): number {
  const t = assertNonNegativeSafeInt(ticks, 'ticks');
  const num = t * AUDIO_SAMPLE_RATE_BIGINT;
  const quotient = num / TICKS_PER_SECOND_BIGINT;
  const remainder = num % TICKS_PER_SECOND_BIGINT;
  const rounded = remainder * 2n >= TICKS_PER_SECOND_BIGINT ? quotient + 1n : quotient;
  return assertSafeResult(rounded, 'ticksToSampleRound');
}

/**
 * First sampled frame offset at or after `ticks`: ceil(ticks * fps / 10_000_000).
 * Traces to BR-M1-002.
 */
export function ticksToFrameOffsetCeil(ticks: number, fps: Fps): number {
  const t = assertNonNegativeSafeInt(ticks, 'ticks');
  const fpsBig = assertValidFps(fps);
  if (t === 0n) return 0;
  const num = t * fpsBig;
  const result = (num + TICKS_PER_SECOND_BIGINT - 1n) / TICKS_PER_SECOND_BIGINT;
  return assertSafeResult(result, 'ticksToFrameOffsetCeil');
}

/**
 * Global/local event frame for a clip starting at `clipStartFrame` and offset `ticks`.
 * eventFrame = clipStartFrame + ceil(ticks * fps / 10_000_000).
 */
export function eventFrame(clipStartFrame: Frame, ticks: number, fps: Fps): Frame {
  const start = assertNonNegativeSafeInt(clipStartFrame, 'clipStartFrame');
  const offset = BigInt(ticksToFrameOffsetCeil(ticks, fps));
  return assertSafeResult(start + offset, 'eventFrame');
}

/**
 * Convert 48 kHz sample count to duration in seconds.
 */
export function samplesToDurationSec(sampleCount: number): number {
  assertNonNegativeSafeInt(sampleCount, 'sampleCount');
  return sampleCount / AUDIO_SAMPLE_RATE;
}
