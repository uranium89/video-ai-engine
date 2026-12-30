import { describe, expect, it } from 'vitest';
import type { FrozenSpeech } from '@video-ai-engine/contracts';
import {
  countGraphemes,
  formatSrtTimestamp,
  frameToMsFloor,
  groupWordsIntoCaptions,
  renderSrt,
} from './captions.js';

function makeSpeech(words: { offsetTicks: number; durationTicks: number; text: string }[]): FrozenSpeech {
  return {
    pcmHash: '0'.repeat(64),
    sampleRate: 48000,
    channels: 1,
    sampleCount: 48000 * 5,
    words,
    visemes: [],
  };
}

describe('BR-M3-005 / BR-M3-007: Unicode-safe captions and SRT writer', () => {
  it('counts Unicode graphemes accurately for Vietnamese combining marks and emoji', () => {
    // "e" + combining acute accent is 1 grapheme cluster.
    expect(countGraphemes('e\u0301')).toBe(1);
    expect(countGraphemes('Việt')).toBe(4);
    expect(countGraphemes('👋🏽')).toBe(1);
  });

  it('groups words into non-overlapping clamped cues at 24/30/60 fps', () => {
    const speech = makeSpeech([
      { offsetTicks: 0, durationTicks: 3_000_000, text: 'Xin' },
      { offsetTicks: 3_500_000, durationTicks: 3_000_000, text: 'chào' },
      { offsetTicks: 7_000_000, durationTicks: 3_000_000, text: 'Việt' },
      { offsetTicks: 10_500_000, durationTicks: 3_000_000, text: 'Nam!' },
      { offsetTicks: 14_000_000, durationTicks: 3_000_000, text: 'Hôm' },
      { offsetTicks: 17_500_000, durationTicks: 3_000_000, text: 'nay' },
      { offsetTicks: 21_000_000, durationTicks: 3_000_000, text: 'rất' },
      { offsetTicks: 24_500_000, durationTicks: 3_000_000, text: 'đẹp.' },
    ]);

    for (const fps of [24, 30, 60] as const) {
      const clipEnd = fps * 3;
      const cues = groupWordsIntoCaptions(0, clipEnd, fps, speech, 'fallback', {
        maxWordsPerCue: 3,
        maxCharsPerCue: 20,
      });
      expect(cues.length).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]!;
        expect(cue.startFrame).toBeGreaterThanOrEqual(0);
        expect(cue.endFrame).toBeLessThanOrEqual(clipEnd);
        expect(cue.endFrame).toBeGreaterThan(cue.startFrame);
        if (i > 0) {
          expect(cue.startFrame).toBeGreaterThanOrEqual(cues[i - 1]!.endFrame);
        }
      }
      expect(cues.map((c) => c.text).join(' ')).toBe('Xin chào Việt Nam! Hôm nay rất đẹp.');
    }
  });

  it('formats SRT timestamps and writes valid UTF-8 SRT', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(3_723_456)).toBe('01:02:03,456');
    expect(frameToMsFloor(45, 30)).toBe(1500);

    const srt = renderSrt(
      [
        { startFrame: 0, endFrame: 45, text: 'Xin chào Việt Nam!' },
        { startFrame: 45, endFrame: 90, text: 'Chào mừng 👋🏽' },
      ],
      30,
    );

    expect(srt).toBe(
      [
        '1',
        '00:00:00,000 --> 00:00:01,500',
        'Xin chào Việt Nam!',
        '',
        '2',
        '00:00:01,500 --> 00:00:03,000',
        'Chào mừng 👋🏽',
        '',
      ].join('\n'),
    );
  });

  it('rejects overlapping or zero-length cues in strict mode', () => {
    expect(() =>
      renderSrt([{ startFrame: 10, endFrame: 10, text: 'zero' }], 30),
    ).toThrow(RangeError);
    expect(() =>
      renderSrt(
        [
          { startFrame: 0, endFrame: 60, text: 'first' },
          { startFrame: 30, endFrame: 90, text: 'overlap' },
        ],
        30,
      ),
    ).toThrow(RangeError);
  });

  it('clamps overlaps and skips zero-length cues when strict=false', () => {
    const srt = renderSrt(
      [
        { startFrame: 0, endFrame: 60, text: 'first' },
        { startFrame: 10, endFrame: 10, text: 'zero' },
        { startFrame: 30, endFrame: 90, text: 'second' },
      ],
      30,
      { strict: false },
    );
    expect(srt).toContain('00:00:00,000 --> 00:00:02,000');
    expect(srt).toContain('00:00:02,000 --> 00:00:03,000');
    expect(srt).not.toContain('zero');
  });
});
