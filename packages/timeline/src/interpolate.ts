export type EasingName =
  | 'linear'
  | 'step'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutCubic'
  | 'easeOutBack';

export type LoopMode = 'once' | 'repeat' | 'pingpong';

export interface ScalarKeyframe {
  readonly frame: number;
  readonly value: number;
  readonly ease?: EasingName;
}

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

/**
 * Pure easing allowlist per docs/ANIMATION.md §1. Input clamped to [0, 1].
 */
export function applyEasing(t: number, ease: EasingName = 'linear'): number {
  const x = clamp01(t);
  switch (ease) {
    case 'linear':
      return x;
    case 'step':
      return x >= 1 ? 1 : 0;
    case 'easeInQuad':
      return x * x;
    case 'easeOutQuad':
      return 1 - (1 - x) * (1 - x);
    case 'easeInOutCubic':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'easeOutBack': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
  }
}

export function lerp(from: number, to: number, t: number, ease: EasingName = 'linear'): number {
  const e = applyEasing(t, ease);
  return from + (to - from) * e;
}

/**
 * Shortest signed angle delta from `fromDeg` to `toDeg` in (-180, 180].
 */
export function shortestSignedAngleDeg(fromDeg: number, toDeg: number): number {
  let delta = (toDeg - fromDeg) % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

export function lerpAngleDeg(
  fromDeg: number,
  toDeg: number,
  t: number,
  ease: EasingName = 'linear',
): number {
  const delta = shortestSignedAngleDeg(fromDeg, toDeg);
  return fromDeg + delta * applyEasing(t, ease);
}

/**
 * Evaluates loop-mapped frame index inside [0, durationFrames - 1].
 * Handles durationFrames === 1 safely. Per docs/ANIMATION.md §1.
 */
export function loopLocalFrame(
  localFrame: number,
  durationFrames: number,
  mode: LoopMode,
): number {
  if (!Number.isSafeInteger(durationFrames) || durationFrames < 1) {
    throw new RangeError(`durationFrames must be a positive safe integer, got ${durationFrames}`);
  }
  if (!Number.isFinite(localFrame)) {
    throw new RangeError(`localFrame must be finite, got ${localFrame}`);
  }
  if (durationFrames === 1) return 0;

  const last = durationFrames - 1;
  switch (mode) {
    case 'once': {
      if (localFrame <= 0) return 0;
      if (localFrame >= last) return last;
      return Math.floor(localFrame);
    }
    case 'repeat': {
      const m = localFrame % durationFrames;
      return m < 0 ? m + durationFrames : m;
    }
    case 'pingpong': {
      const period = 2 * last;
      const m = localFrame % period;
      const wrapped = m < 0 ? m + period : m;
      return wrapped <= last ? wrapped : period - wrapped;
    }
  }
}

/**
 * Transition progress per docs/ANIMATION.md §5:
 * - frame 0 => 0
 * - last frame (durationFrames - 1) => 1 for durationFrames >= 2
 * - 1-frame transition acts as cut => 1
 */
export function transitionProgress(localFrame: number, durationFrames: number): number {
  if (!Number.isSafeInteger(durationFrames) || durationFrames < 0) {
    throw new RangeError(`durationFrames must be >= 0, got ${durationFrames}`);
  }
  if (durationFrames <= 1) return 1;
  if (localFrame <= 0) return 0;
  if (localFrame >= durationFrames - 1) return 1;
  return localFrame / (durationFrames - 1);
}

/**
 * Pure keyframe lookup supporting arbitrary seek order (no prior state).
 */
export function sampleKeyframes(keys: readonly ScalarKeyframe[], frame: number): number {
  if (keys.length === 0) {
    throw new RangeError('sampleKeyframes requires at least one keyframe');
  }
  const first = keys[0];
  if (first === undefined) {
    throw new RangeError('sampleKeyframes requires at least one keyframe');
  }
  if (frame <= first.frame || keys.length === 1) {
    return first.value;
  }
  const last = keys[keys.length - 1];
  if (last === undefined) {
    return first.value;
  }
  if (frame >= last.frame) {
    return last.value;
  }

  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (k0 === undefined || k1 === undefined) continue;
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return k1.value;
      const t = (frame - k0.frame) / span;
      return lerp(k0.value, k1.value, t, k0.ease ?? 'linear');
    }
  }
  return last.value;
}

/**
 * Stateless keyed PRNG returning a deterministic float in [0, 1).
 * Uses FNV-1a mixing + SplitMix32 finalizer so repeated/out-of-order calls are identical.
 */
export function seededUnitFloat(seed: number, ...keys: readonly number[]): number {
  let h = (seed >>> 0) ^ 0x811c9dc5;
  for (const k of keys) {
    h ^= k | 0;
    h = Math.imul(h, 0x01000193);
  }
  h = (h + 0x9e3779b9) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 0x1_0000_0000;
}
