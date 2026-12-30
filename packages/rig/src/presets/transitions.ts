import type { TransitionKind } from '@video-ai-engine/contracts';
import { transitionProgress } from '@video-ai-engine/timeline';

export const TRANSITION_PRESET_NAMES: readonly TransitionKind[] = [
  'cut',
  'fade',
  'crossfade',
  'slide-left',
  'slide-right',
  'wipe',
];

export interface TransitionSample {
  readonly kind: TransitionKind;
  readonly active: boolean;
  readonly progress: number; // [0, 1]
  readonly currentAlpha: number;
  readonly previousAlpha: number;
  readonly currentOffsetX: number;
  readonly previousOffsetX: number;
  readonly wipeClipWidth: number;
}

/**
 * Pure transition evaluator covering all 6 transition kinds per docs/ANIMATION.md §5 & BR-M2-005.
 * A 1-frame non-cut transition acts as a cut.
 */
export function evaluateTransition(
  kind: TransitionKind,
  durationFrames: number,
  localFrame: number,
  width: number,
): TransitionSample {
  if (kind === 'cut' || durationFrames <= 1 || localFrame >= durationFrames) {
    return {
      kind,
      active: false,
      progress: 1,
      currentAlpha: 1,
      previousAlpha: 0,
      currentOffsetX: 0,
      previousOffsetX: 0,
      wipeClipWidth: width,
    };
  }

  const p = transitionProgress(localFrame, durationFrames);
  switch (kind) {
    case 'fade':
      return {
        kind,
        active: true,
        progress: p,
        currentAlpha: p,
        previousAlpha: 0,
        currentOffsetX: 0,
        previousOffsetX: 0,
        wipeClipWidth: width,
      };
    case 'crossfade':
      return {
        kind,
        active: true,
        progress: p,
        currentAlpha: p,
        previousAlpha: 1 - p,
        currentOffsetX: 0,
        previousOffsetX: 0,
        wipeClipWidth: width,
      };
    case 'slide-left':
      return {
        kind,
        active: true,
        progress: p,
        currentAlpha: 1,
        previousAlpha: 1,
        currentOffsetX: Math.round((1 - p) * width),
        previousOffsetX: Math.round(-p * width),
        wipeClipWidth: width,
      };
    case 'slide-right':
      return {
        kind,
        active: true,
        progress: p,
        currentAlpha: 1,
        previousAlpha: 1,
        currentOffsetX: Math.round(-(1 - p) * width),
        previousOffsetX: Math.round(p * width),
        wipeClipWidth: width,
      };
    case 'wipe':
      return {
        kind,
        active: true,
        progress: p,
        currentAlpha: 1,
        previousAlpha: 1,
        currentOffsetX: 0,
        previousOffsetX: 0,
        wipeClipWidth: Math.round(p * width),
      };
  }
}
