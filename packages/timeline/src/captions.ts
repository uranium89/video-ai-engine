import type { CaptionCue, Fps, FrozenSpeech } from '@video-ai-engine/contracts';
import { eventFrame } from './clock.js';

export interface CaptionGroupOptions {
  readonly maxWordsPerCue?: number;
  readonly maxCharsPerCue?: number;
}

export interface SrtRenderOptions {
  /** When true (default), throws on zero/negative durations or overlapping cues. */
  readonly strict?: boolean;
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Counts user-perceived grapheme clusters so combining diacritics (e.g., Vietnamese),
 * CJK, and emoji sequences are never miscounted or split mid-cluster.
 */
export function countGraphemes(text: string): number {
  let count = 0;
  for (const _ of graphemeSegmenter.segment(text)) {
    count++;
  }
  return count;
}

/**
 * Groups speech word timings into deterministic, non-overlapping, Unicode-safe caption cues
 * clamped strictly within [clipStartFrame, clipEndFrame).
 * Shared by lock compilation and SRT export.
 * Traces to BR-M3-005.
 */
export function groupWordsIntoCaptions(
  clipStartFrame: number,
  clipEndFrame: number,
  fps: Fps,
  speech: FrozenSpeech | undefined,
  fallbackText: string,
  options: CaptionGroupOptions = {},
): CaptionCue[] {
  if (
    !Number.isSafeInteger(clipStartFrame) ||
    !Number.isSafeInteger(clipEndFrame) ||
    clipStartFrame < 0 ||
    clipEndFrame <= clipStartFrame
  ) {
    throw new RangeError(
      `Invalid caption frame range [${clipStartFrame}, ${clipEndFrame}).`,
    );
  }

  if (speech === undefined || speech.words.length === 0) {
    return [{ startFrame: clipStartFrame, endFrame: clipEndFrame, text: fallbackText }];
  }

  const maxWords = Math.max(1, options.maxWordsPerCue ?? 5);
  const maxChars = Math.max(1, options.maxCharsPerCue ?? 42);

  const groups: { firstIdx: number; lastIdx: number; text: string }[] = [];
  let startIdx = 0;

  while (startIdx < speech.words.length) {
    const firstWord = speech.words[startIdx];
    if (firstWord === undefined) {
      startIdx++;
      continue;
    }
    const parts: string[] = [firstWord.text];
    let charCount = countGraphemes(firstWord.text);
    let endIdx = startIdx;

    while (endIdx + 1 < speech.words.length && parts.length < maxWords) {
      const nextWord = speech.words[endIdx + 1];
      if (nextWord === undefined) break;
      const candidateLen = charCount + 1 + countGraphemes(nextWord.text);
      if (candidateLen > maxChars) break;
      parts.push(nextWord.text);
      charCount = candidateLen;
      endIdx++;
    }

    groups.push({
      firstIdx: startIdx,
      lastIdx: endIdx,
      text: parts.join(' '),
    });
    startIdx = endIdx + 1;
  }

  const cues: CaptionCue[] = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi];
    if (group === undefined) continue;
    const first = speech.words[group.firstIdx];
    const last = speech.words[group.lastIdx];
    if (first === undefined || last === undefined) continue;

    const prevEnd =
      cues.length > 0 ? (cues[cues.length - 1]?.endFrame ?? clipStartFrame) : clipStartFrame;
    const rawStart = eventFrame(clipStartFrame, first.offsetTicks, fps);
    const startFrame = Math.min(clipEndFrame - 1, Math.max(prevEnd, rawStart));

    const endTicks = last.offsetTicks + last.durationTicks;
    const rawEnd = eventFrame(clipStartFrame, endTicks, fps);
    const nextGroup = groups[gi + 1];
    const nextWord = nextGroup !== undefined ? speech.words[nextGroup.firstIdx] : undefined;
    const nextStart =
      nextWord !== undefined ? eventFrame(clipStartFrame, nextWord.offsetTicks, fps) : clipEndFrame;

    // Clamp end strictly inside clipEndFrame and do not cross next cue start when nextStart > startFrame.
    const upperBound = nextStart > startFrame ? Math.min(clipEndFrame, nextStart) : clipEndFrame;
    const endFrame = Math.max(startFrame + 1, Math.min(upperBound, Math.max(rawEnd, upperBound)));

    cues.push({
      startFrame,
      endFrame,
      text: group.text,
    });
  }

  return cues;
}

/**
 * Converts a non-negative frame index to integer milliseconds using BigInt floor division.
 */
export function frameToMsFloor(frame: number, fps: Fps): number {
  if (!Number.isSafeInteger(frame) || frame < 0) {
    throw new RangeError(`frame must be a non-negative safe integer, got ${frame}`);
  }
  return Number((BigInt(frame) * 1000n) / BigInt(fps));
}

/**
 * Formats integer milliseconds into SubRip timestamp format `HH:MM:SS,mmm`.
 */
export function formatSrtTimestamp(ms: number): string {
  if (!Number.isSafeInteger(ms) || ms < 0) {
    throw new RangeError(`SRT timestamp ms must be a non-negative integer, got ${ms}`);
  }
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return (
    `${String(hours).padStart(2, '0')}:` +
    `${String(minutes).padStart(2, '0')}:` +
    `${String(seconds).padStart(2, '0')},` +
    `${String(millis).padStart(3, '0')}`
  );
}

/**
 * Renders frame-aligned caption cues into a UTF-8 SubRip (`.srt`) string.
 * Traces to BR-M3-007.
 */
export function renderSrt(
  cues: readonly CaptionCue[],
  fps: Fps,
  options: SrtRenderOptions = {},
): string {
  const strict = options.strict ?? true;
  const blocks: string[] = [];
  let prevEndMs = 0;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (cue === undefined) continue;

    let startMs = frameToMsFloor(cue.startFrame, fps);
    const endMs = frameToMsFloor(cue.endFrame, fps);

    if (endMs <= startMs) {
      if (strict) {
        throw new RangeError(
          `SRT cue ${i + 1} has non-positive duration: ${startMs}ms -> ${endMs}ms.`,
        );
      }
      continue;
    }

    if (startMs < prevEndMs) {
      if (strict) {
        throw new RangeError(
          `SRT cue ${i + 1} overlaps previous cue (${startMs}ms < ${prevEndMs}ms).`,
        );
      }
      startMs = prevEndMs;
      if (endMs <= startMs) {
        continue;
      }
    }

    prevEndMs = endMs;
    const text = cue.text.replace(/\r\n/g, '\n');
    blocks.push(
      `${blocks.length + 1}\n${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}\n${text}`,
    );
  }

  return blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '';
}
