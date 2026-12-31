import type { Fps, LockedMotionClip } from '@video-ai-engine/contracts';
import { applyEasing } from '@video-ai-engine/timeline';
import { blendAttachment, blendPoses, emptyBoneDelta, sampleMotionClip, type PoseSample } from '../motion.js';
import { getMotionPreset } from './motions.js';

export function getPresenterMotion(ref: string) {
  const clip = getMotionPreset(ref);
  return clip && `${clip.id}@${clip.version}` === ref ? clip : undefined;
}

// The starter clips describe a side-view stride and seat. On a front-facing puppet,
// lift alternate knees and shorten the seated thighs instead of crossing the feet.
function sample(track: LockedMotionClip, frame: number, fps: Fps): PoseSample {
  const clip = getPresenterMotion(track.preset);
  if (!clip) {
    throw new Error(`Missing animation preset ${track.preset}`);
  }
  const pose = sampleMotionClip(clip, frame - track.startFrame, fps, track.durationFrames);
  const bone = (id: string) => pose[id] ??= emptyBoneDelta();
  switch (clip.id) {
    case 'starter.walk-in-place':
      for (const side of ['l', 'r']) {
        const thigh = bone('thigh-' + side);
        const stride = thigh.rotation / 22;
        thigh.rotation = 0;
        thigh.scaleY = 1 - 0.24 * Math.max(0, stride);
        bone('arm-' + side).rotation *= 0.55;
      }
      break;
    case 'starter.sit':
      for (const side of ['l', 'r']) {
        const thigh = bone('thigh-' + side);
        thigh.rotation = bone('shin-' + side).rotation = 0;
        thigh.scaleY = 1 - bone('pelvis').y / 148;
        bone('arm-' + side).rotation = side === 'l' ? 12 : -12;
        bone('forearm-' + side).rotation = side === 'l' ? -39 : 39;
      }
      break;
    case 'starter.talk':
      bone('arm-r').rotation = -14;
      bone('forearm-r').rotation -= 56;
      bone('hand-r').rotation = -7;
      break;
    case 'starter.think':
      bone('arm-r').rotation = -4;
      bone('forearm-r').rotation = 157;
      break;
    case 'starter.nod':
      bone('head').y = bone('head').rotation;
      bone('head').rotation *= 0.2;
      break;
    case 'starter.wave':
      bone('arm-r').rotation += 35;
      bone('forearm-r').rotation -= 65;
      break;
  }
  return pose;
}

/** Sample both sides of a cut directly from the timeline, including on a cold seek. */
export function samplePresenterPose(
  motions: readonly LockedMotionClip[], track: LockedMotionClip | undefined,
  frame: number, fps: Fps, sceneDuration: number,
): { pose: PoseSample; preset: string } {
  if (!track) return { pose: {}, preset: '' };
  let pose = sample(track, frame, fps);
  let preset = track.preset;
  const blendFrames = Math.min(Math.ceil(fps / 4), Math.floor(track.durationFrames / 3));
  const end = track.startFrame + track.durationFrames;
  if (blendFrames && track.startFrame > 0 && frame < track.startFrame + blendFrames) {
    const prior = motions.find(m => m.startFrame + m.durationFrames === track.startFrame);
    const from = prior ? sample(prior, track.startFrame - 1, fps) : {};
    const weight = applyEasing((frame - track.startFrame + 1) / blendFrames, 'easeInOutCubic');
    pose = blendPoses(from, pose, weight);
    preset = blendAttachment(prior?.preset ?? '', preset, weight);
  } else if (blendFrames && end < sceneDuration && frame >= end - blendFrames &&
      !motions.some(m => m.startFrame === end)) {
    // Release into the bind pose when the next frame has no motion track.
    const weight = applyEasing((end - frame) / blendFrames, 'easeInOutCubic');
    pose = blendPoses({}, pose, weight);
    preset = blendAttachment('', preset, weight);
  }
  for (const side of ['l', 'r']) {
    const thigh = pose['thigh-' + side];
    if (thigh && thigh.scaleY !== 1) {
      // Foreshortening belongs to the thigh only, never the shoe.
      (pose['shin-' + side] ??= emptyBoneDelta()).scaleY = 1 / thigh.scaleY;
    }
  }
  return { pose, preset };
}
