import {
  applyEasing,
  lerp,
  lerpAngleDeg,
  loopLocalFrame,
  type EasingName,
  type LoopMode,
} from '@video-ai-engine/timeline';
import { RigValidationError } from './skeleton.js';

export type BoneProperty = 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY';

export interface MotionKeyframe {
  readonly frame: number;
  readonly value: number;
  readonly ease?: EasingName;
}

export interface MotionChannel {
  readonly bone: string;
  readonly property: BoneProperty;
  readonly keys: readonly MotionKeyframe[];
}

export interface MotionClip {
  readonly id: string;
  readonly version: string;
  readonly skeleton: string; // exact `id@version`
  readonly fps: 24 | 30 | 60;
  readonly durationFrames: number;
  readonly loop: LoopMode;
  readonly channels: readonly MotionChannel[];
}

export interface BoneLocalDelta {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export type PoseSample = Record<string, BoneLocalDelta>;

export function emptyBoneDelta(): BoneLocalDelta {
  return { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
}

/**
 * Validates motion clip invariants per BR-M2-002 and docs/ANIMATION.md §1, §3.
 */
export function validateMotionClip(clip: MotionClip): void {
  if (!Number.isSafeInteger(clip.durationFrames) || clip.durationFrames < 1) {
    throw new RigValidationError(
      `Motion "${clip.id}" durationFrames must be >= 1, got ${clip.durationFrames}.`,
    );
  }
  const seenChannels = new Set<string>();
  for (const ch of clip.channels) {
    const key = `${ch.bone}:${ch.property}`;
    if (seenChannels.has(key)) {
      throw new RigValidationError(
        `Motion "${clip.id}" has duplicate channel for bone "${ch.bone}" property "${ch.property}".`,
      );
    }
    seenChannels.add(key);

    if (ch.keys.length === 0) {
      throw new RigValidationError(`Motion "${clip.id}" channel "${key}" has no keyframes.`);
    }
    const first = ch.keys[0];
    const last = ch.keys[ch.keys.length - 1];
    if (first === undefined || first.frame !== 0) {
      throw new RigValidationError(`Motion "${clip.id}" channel "${key}" must start at frame 0.`);
    }
    if (last === undefined || last.frame !== clip.durationFrames - 1) {
      throw new RigValidationError(
        `Motion "${clip.id}" channel "${key}" must end at frame ${clip.durationFrames - 1}.`,
      );
    }

    let prevFrame = -1;
    for (const k of ch.keys) {
      if (!Number.isSafeInteger(k.frame) || k.frame <= prevFrame) {
        throw new RigValidationError(
          `Motion "${clip.id}" channel "${key}" keyframes must be strictly sorted unique integers.`,
        );
      }
      if (!Number.isFinite(k.value)) {
        throw new RigValidationError(
          `Motion "${clip.id}" channel "${key}" contains non-finite value at frame ${k.frame}.`,
        );
      }
      prevFrame = k.frame;
    }
  }
}

function sampleChannelAtFloatFrame(channel: MotionChannel, floatFrame: number): number {
  const keys = channel.keys;
  const first = keys[0];
  if (first === undefined) {
    throw new RigValidationError(`Channel "${channel.bone}:${channel.property}" has no keys.`);
  }
  if (keys.length === 1 || floatFrame <= first.frame) {
    return first.value;
  }
  const last = keys[keys.length - 1];
  if (last === undefined) return first.value;
  if (floatFrame >= last.frame) {
    return last.value;
  }

  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (k0 === undefined || k1 === undefined) continue;
    if (floatFrame >= k0.frame && floatFrame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return k1.value;
      const t = (floatFrame - k0.frame) / span;
      const ease = k0.ease ?? 'linear';
      if (channel.property === 'rotation') {
        return lerpAngleDeg(k0.value, k1.value, t, ease);
      }
      return lerp(k0.value, k1.value, t, ease);
    }
  }
  return last.value;
}

/**
 * Pure clip sampling at project-timeline localFrame relative to clip start.
 * - `once`: stretches full clip across `requestedDurationFrames` and holds terminal pose.
 * - `repeat`: plays at authored rate 1.0 starting phase 0.
 * - `pingpong`: alternates forward/backward with period 2*(duration-1).
 */
export function sampleMotionClip(
  clip: MotionClip,
  clipLocalFrame: number,
  projectFps: 24 | 30 | 60,
  requestedDurationFrames: number,
): PoseSample {
  const sample: PoseSample = {};
  if (clip.channels.length === 0) return sample;

  let authoredFrame: number;
  if (clip.durationFrames === 1) {
    authoredFrame = 0;
  } else if (clip.loop === 'once') {
    const denom = Math.max(1, requestedDurationFrames - 1);
    const progress = Math.max(0, Math.min(1, clipLocalFrame / denom));
    authoredFrame = progress * (clip.durationFrames - 1);
  } else {
    // Convert project frame to authored clip frame rationally: clipLocalFrame * clip.fps / projectFps
    const rawAuthored = (Math.max(0, clipLocalFrame) * clip.fps) / projectFps;
    const baseInt = Math.floor(rawAuthored);
    const frac = rawAuthored - baseInt;
    const mapped = loopLocalFrame(baseInt, clip.durationFrames, clip.loop);
    authoredFrame = Math.min(clip.durationFrames - 1, mapped + frac);
  }

  for (const ch of clip.channels) {
    let delta = sample[ch.bone];
    if (delta === undefined) {
      delta = emptyBoneDelta();
      sample[ch.bone] = delta;
    }
    const v = sampleChannelAtFloatFrame(ch, authoredFrame);
    switch (ch.property) {
      case 'x':
        delta.x = v;
        break;
      case 'y':
        delta.y = v;
        break;
      case 'rotation':
        delta.rotation = v;
        break;
      case 'scaleX':
        delta.scaleX = Math.max(0.01, v);
        break;
      case 'scaleY':
        delta.scaleY = Math.max(0.01, v);
        break;
    }
  }
  return sample;
}

/**
 * Pure pose blend between two independent PoseSamples.
 * Uses shortest signed angle for rotation and clamped weight [0, 1].
 */
export function blendPoses(a: PoseSample, b: PoseSample, weight: number): PoseSample {
  const w = applyEasing(weight, 'linear');
  const boneIds = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: PoseSample = {};

  for (const id of boneIds) {
    const da = a[id] ?? emptyBoneDelta();
    const db = b[id] ?? emptyBoneDelta();
    out[id] = {
      x: lerp(da.x, db.x, w),
      y: lerp(da.y, db.y, w),
      rotation: lerpAngleDeg(da.rotation, db.rotation, w),
      scaleX: lerp(da.scaleX, db.scaleX, w),
      scaleY: lerp(da.scaleY, db.scaleY, w),
    };
  }
  return out;
}

/**
 * Discrete attachment switch rule per docs/ANIMATION.md §1: switch at weight >= 0.5.
 */
export function blendAttachment(fromAttachment: string, toAttachment: string, weight: number): string {
  return weight >= 0.5 ? toAttachment : fromAttachment;
}
