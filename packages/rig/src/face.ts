import type { ExpressionKind, Fps, LockedMouthKey, MouthState, VisemeTiming } from '@video-ai-engine/contracts';
import { eventFrame, seededUnitFloat } from '@video-ai-engine/timeline';

/**
 * Exhaustive Azure viseme ID (0..21) -> starter mouth state map per docs/ANIMATION.md §4.
 * Visual grouping for starter cutout rig; tuned via reviewed samples.
 */
export const STARTER_VISEME_MAP: Readonly<Record<number, MouthState>> = {
  0: 'rest',
  1: 'open',
  2: 'open',
  3: 'open',
  4: 'wide',
  5: 'narrow',
  6: 'wide',
  7: 'rounded',
  8: 'rounded',
  9: 'open',
  10: 'open',
  11: 'open',
  12: 'tongue',
  13: 'narrow',
  14: 'wide',
  15: 'narrow',
  16: 'narrow',
  17: 'narrow',
  18: 'teeth',
  19: 'narrow',
  20: 'tongue',
  21: 'wide',
};

export function mapVisemeToMouth(visemeId: number): MouthState {
  if (!Number.isInteger(visemeId) || visemeId < 0 || visemeId > 21) {
    throw new RangeError(`Azure viseme ID must be an integer in [0..21], got ${visemeId}`);
  }
  return STARTER_VISEME_MAP[visemeId] ?? 'rest';
}

/**
 * Builds deterministic mouth schedule for a speech clip per BR-M2-003 and docs/ANIMATION.md §4.
 * - Initial `rest` before first event.
 * - Event frame = clipStartFrame + ceil(offsetTicks * fps / 10_000_000).
 * - Multiple events on same frame: latest `offsetTicks` wins, stable input index tie-break.
 * - Returns to `rest` at actual audio end frame.
 */
export function scheduleMouthStates(
  clipStartFrame: number,
  fps: Fps,
  audioEndFrame: number,
  visemes: readonly VisemeTiming[],
): LockedMouthKey[] {
  const indexed = visemes.map((v, seq) => ({
    frame: eventFrame(clipStartFrame, v.offsetTicks, fps),
    offsetTicks: v.offsetTicks,
    seq,
    mouth: mapVisemeToMouth(v.id),
  }));

  const byFrame = new Map<number, { offsetTicks: number; seq: number; mouth: MouthState }>();
  for (const ev of indexed) {
    if (ev.frame >= audioEndFrame) continue;
    const prev = byFrame.get(ev.frame);
    if (
      prev === undefined ||
      ev.offsetTicks > prev.offsetTicks ||
      (ev.offsetTicks === prev.offsetTicks && ev.seq > prev.seq)
    ) {
      byFrame.set(ev.frame, {
        offsetTicks: ev.offsetTicks,
        seq: ev.seq,
        mouth: ev.mouth,
      });
    }
  }

  const schedule: LockedMouthKey[] = [{ frame: 0, mouth: 'rest' }];
  const sortedFrames = [...byFrame.keys()].sort((a, b) => a - b);
  for (const f of sortedFrames) {
    const entry = byFrame.get(f);
    if (entry === undefined) continue;
    const last = schedule[schedule.length - 1];
    if (last !== undefined && last.frame === f) {
      schedule[schedule.length - 1] = { frame: f, mouth: entry.mouth };
    } else if (last === undefined || last.mouth !== entry.mouth) {
      schedule.push({ frame: f, mouth: entry.mouth });
    }
  }

  if (audioEndFrame > 0) {
    const last = schedule[schedule.length - 1];
    if (last !== undefined && last.mouth !== 'rest' && audioEndFrame > last.frame) {
      schedule.push({ frame: audioEndFrame, mouth: 'rest' });
    }
  }

  return schedule;
}

export function sampleMouthSchedule(
  schedule: readonly LockedMouthKey[],
  localFrame: number,
): MouthState {
  let state: MouthState = 'rest';
  for (const key of schedule) {
    if (key.frame <= localFrame) {
      state = key.mouth;
    } else {
      break;
    }
  }
  return state;
}

function hashStringId(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

/**
 * Stateless deterministic blink scheduler keyed by (seed, actorId, localFrame, fps).
 * Produces natural 3-5 frame blinks roughly every 2.5-5.0 seconds.
 */
export function isBlinkFrame(
  seed: number,
  actorId: string,
  localFrame: number,
  fps: Fps,
): boolean {
  if (localFrame < 0) return false;
  const actorHash = hashStringId(actorId);
  const windowFrames = Math.round(fps * 4);
  const blinkDuration = Math.max(2, Math.round(fps * 0.14));
  const windowIdx = Math.floor(localFrame / windowFrames);
  const offsetInWindow = localFrame - windowIdx * windowFrames;
  const startOffset = Math.floor(
    seededUnitFloat(seed, actorHash, windowIdx, 7919) * Math.max(1, windowFrames - blinkDuration - 4),
  );
  return offsetInWindow >= startOffset && offsetInWindow < startOffset + blinkDuration;
}

export function expressionBrowAttachment(expression: ExpressionKind): string {
  return `brows-${expression}`;
}

export function expressionMouthFallback(expression: ExpressionKind): MouthState {
  switch (expression) {
    case 'neutral':
      return 'rest';
    case 'happy':
      return 'wide';
    case 'concerned':
      return 'closed';
    case 'surprised':
      return 'rounded';
  }
}
