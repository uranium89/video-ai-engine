import { describe, expect, it } from 'vitest';
import { frameToSampleFloor } from '@video-ai-engine/timeline';
import { mixAudioTimeline } from './mixer.js';

describe('BR-M3-006: deterministic 48 kHz audio mixer', () => {
  it('produces exact totalSamples across 24/30/60 fps with silence padding', () => {
    const clip = new Int16Array(1600);
    clip.fill(8000);

    for (const fps of [24, 30, 60] as const) {
      const totalFrames = fps * 2;
      const totalSamples = frameToSampleFloor(totalFrames, fps);
      const res = mixAudioTimeline([{ startSample: 0, samples: clip }], totalSamples);
      expect(res.stats.totalSamples).toBe(totalSamples);
      expect(res.stats.clippedSamples).toBe(0);
      expect(res.stats.truncatedSamples).toBe(0);
      expect(res.wavBytes.byteLength).toBe(44 + totalSamples * 2 * 2);
    }
  });

  it('detects clipping on overlapping hot clips and enforces failOnClip', () => {
    const loud = new Int16Array(2400);
    loud.fill(24_000);

    const res = mixAudioTimeline(
      [
        { startSample: 0, samples: loud },
        { startSample: 0, samples: loud },
      ],
      4800,
      { limiter: 'soft-tanh' },
    );
    expect(res.stats.clippedSamples).toBe(2400);
    expect(res.stats.peakLinear).toBeGreaterThan(1.0);

    expect(() =>
      mixAudioTimeline(
        [
          { startSample: 0, samples: loud },
          { startSample: 0, samples: loud },
        ],
        4800,
        { failOnClip: true },
      ),
    ).toThrow(/clipped/);
  });

  it('detects unexpected truncation and enforces failOnTruncate', () => {
    const clip = new Int16Array(5000);
    clip.fill(1000);

    const res = mixAudioTimeline([{ startSample: 1000, samples: clip }], 4000);
    expect(res.stats.truncatedSamples).toBe(2000);

    expect(() =>
      mixAudioTimeline([{ startSample: 1000, samples: clip }], 4000, {
        failOnTruncate: true,
      }),
    ).toThrow(/truncated/);
  });

  it('supports mono output and validates invalid masterGain', () => {
    const clip = new Int16Array(100);
    clip.fill(5000);
    const mono = mixAudioTimeline([{ startSample: 0, samples: clip }], 500, {
      channels: 1,
      masterGain: 0.5,
    });
    expect(mono.wavBytes.byteLength).toBe(44 + 500 * 2);
    expect(() =>
      mixAudioTimeline([{ startSample: 0, samples: clip }], 500, { masterGain: Number.NaN }),
    ).toThrow(RangeError);
  });
});
