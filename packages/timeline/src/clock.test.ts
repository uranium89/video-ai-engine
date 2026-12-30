import { describe, expect, it } from 'vitest';
import {
  AUDIO_SAMPLE_RATE,
  eventFrame,
  frameToSampleFloor,
  ticksToFrameOffsetCeil,
  ticksToSampleRound,
  totalSamplesForFrames,
} from './clock.js';

describe('BR-M1-002: rational frame/sample clock', () => {
  it('computes exact frame-to-sample mappings across 24/30/60 fps', () => {
    expect(frameToSampleFloor(0, 24)).toBe(0);
    expect(frameToSampleFloor(1, 24)).toBe(2000);
    expect(frameToSampleFloor(24, 24)).toBe(AUDIO_SAMPLE_RATE);

    expect(frameToSampleFloor(1, 30)).toBe(1600);
    expect(frameToSampleFloor(300, 30)).toBe(480_000);

    expect(frameToSampleFloor(1, 60)).toBe(800);
    expect(frameToSampleFloor(600, 60)).toBe(480_000);
  });

  it('computes totalSamplesForFrames identically to frameToSampleFloor', () => {
    expect(totalSamplesForFrames(90, 30)).toBe(144_000);
    expect(totalSamplesForFrames(300, 30)).toBe(480_000);
  });

  it('rounds ticks to sample index using half-away-from-zero integer math', () => {
    expect(ticksToSampleRound(0)).toBe(0);
    expect(ticksToSampleRound(10_000_000)).toBe(48_000); // 1 second
    expect(ticksToSampleRound(5_000_000)).toBe(24_000); // 0.5 second
    expect(ticksToSampleRound(104)).toBe(0); // 104 * 48000 = 4_992_000 < 5_000_000
    expect(ticksToSampleRound(105)).toBe(1); // 105 * 48000 = 5_040_000 >= 5_000_000
  });

  it('uses ceiling for event frame offset and preserves boundary alignment', () => {
    expect(ticksToFrameOffsetCeil(0, 30)).toBe(0);
    expect(ticksToFrameOffsetCeil(1, 30)).toBe(1);
    expect(ticksToFrameOffsetCeil(10_000_000, 30)).toBe(30);
    expect(ticksToFrameOffsetCeil(10_000_000, 24)).toBe(24);
    expect(ticksToFrameOffsetCeil(10_000_000, 60)).toBe(60);
    expect(ticksToFrameOffsetCeil(333_333, 30)).toBe(1);
    expect(ticksToFrameOffsetCeil(333_334, 30)).toBe(2);
    expect(eventFrame(10, 10_000_000, 30)).toBe(40);
  });

  it('rejects negative or non-integer inputs', () => {
    expect(() => frameToSampleFloor(-1, 30)).toThrow(RangeError);
    expect(() => frameToSampleFloor(1.5, 30)).toThrow(RangeError);
    expect(() => ticksToSampleRound(-10)).toThrow(RangeError);
    expect(() => ticksToFrameOffsetCeil(Number.NaN, 30)).toThrow(RangeError);
  });
});
