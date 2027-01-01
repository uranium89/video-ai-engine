import type { Fps, LockedMotionClip } from '@video-ai-engine/contracts';
import { blendAttachment, blendPoses, emptyBoneDelta, sampleMotionClip, type PoseSample } from '../motion.js';
import { getMotionPreset } from './motions.js';

export function getPresenterMotion(ref: string) {
  const clip = getMotionPreset(ref);
  return clip && `${clip.id}@${clip.version}` === ref ? clip : undefined;
}

function smoothStep(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

// The starter clips describe a side-view stride and seat. On a front-facing puppet,
// lift alternate knees and shorten the seated thighs instead of crossing the feet.
function sample(track: LockedMotionClip, frame: number, fps: Fps, motions: readonly LockedMotionClip[]): PoseSample {
  const clip = getPresenterMotion(track.preset);
  if (!clip) {
    throw new Error(`Missing animation preset ${track.preset}`);
  }
  const pose = sampleMotionClip(clip, frame - track.startFrame, fps, track.durationFrames);
  const bone = (id: string) => pose[id] ??= emptyBoneDelta();
  const local = frame - track.startFrame;
  const progress = local / Math.max(1, track.durationFrames - 1);
  const phase = 2 * Math.PI * local * clip.fps / (fps * clip.durationFrames);
  // A smooth accent with zero velocity at both ends, independent of seek order.
  const accent = (start: number, end: number) => {
    if (progress <= start || progress >= end) return 0;
    const t = (progress - start) / (end - start);
    return Math.sin(Math.PI * t) ** 2;
  };
  const torso = bone('torso');
  const head = bone('head');
  switch (clip.id) {
    case 'starter.idle':
      torso.scaleY += 0.006 * (1 - Math.cos(phase));
      head.rotation += 0.8 * Math.sin(phase);
      bone('arm-l').rotation += 2 + Math.sin(phase - 0.4);
      break;
    case 'starter.listen':
      torso.y -= 2 * (1 - Math.cos(phase));
      head.x += 3 * Math.sin(phase - 0.5);
      bone('arm-r').rotation -= 3 + Math.sin(phase);
      break;
    case 'starter.point-left':
    case 'starter.point-right': {
      const left = clip.id === 'starter.point-left';
      const sign = left ? 1 : -1;
      const side = left ? 'l' : 'r';
      const prep = accent(0, 0.21);
      const reach = smoothStep((progress - 0.1) / 0.31);
      const arm = bone('arm-' + side);
      arm.rotation = arm.rotation * reach - sign * 6 * prep;
      bone('forearm-' + side).rotation *= reach;
      bone('hand-' + side).rotation += sign * (6 * accent(0.28, 0.55) - 2 * accent(0.55, 0.8));
      torso.rotation += sign * (2 * prep - 3 * accent(0.12, 0.82));
      head.rotation -= sign * 3 * accent(0.05, 0.65);
      break;
    }
    case 'starter.shake-head':
      head.y += 0.04 * head.x ** 2;
      torso.rotation += 1.4 * Math.sin(4 * Math.PI * progress) * accent(0, 1);
      break;
    case 'starter.surprised':
      torso.scaleY += 0.035 * accent(0.12, 0.54) - 0.029 * accent(0, 0.17);
      head.rotation -= 6 * accent(0.19, 0.68);
      bone('forearm-l').rotation += 24 * accent(0.14, 0.76);
      bone('forearm-r').rotation -= 24 * accent(0.14, 0.76);
      break;
    case 'starter.walk-in-place': {
      // Move the bounce above the hips so the supporting foot stays grounded.
      const stride = Math.cos(phase);
      torso.y -= 6 * stride ** 2;
      bone('pelvis').y = 0;
      torso.rotation += 1.6 * stride;
      head.rotation -= 1.3 * Math.cos(phase - 0.45);
      for (const side of ['l', 'r']) {
        const sign = side === 'l' ? 1 : -1;
        const lift = Math.max(0, -sign * stride) ** 2;
        const thigh = bone('thigh-' + side);
        thigh.rotation = sign * 2.5 * lift;
        thigh.scaleY = 1 - 0.24 * lift;
        // Let the knee lead the ankle out, with the standing shoe fixed.
        bone('shin-' + side).rotation = -thigh.rotation;
        bone('foot-' + side).rotation = sign * 5 * lift * Math.sin(phase);
        bone('arm-' + side).rotation = sign * 9 + 5 * stride;
        bone('forearm-' + side).rotation = -sign * 4 + 3 * Math.cos(phase - 0.45);
        bone('hand-' + side).rotation = 3 * Math.cos(phase - 0.85);
      }
      break;
    }
    case 'starter.sit':
      torso.scaleY += 0.005 * (1 - Math.cos(2 * Math.PI * local / (3 * fps)));
      for (const side of ['l', 'r']) {
        const thigh = bone('thigh-' + side);
        thigh.rotation = bone('shin-' + side).rotation = 0;
        thigh.scaleY = 1 - bone('pelvis').y / 148;
        bone('hand-' + side).rotation = side === 'l' ? 12 : -12;
        bone('arm-' + side).rotation = side === 'l' ? 12 : -12;
        bone('forearm-' + side).rotation = side === 'l' ? -39 : 39;
      }
      break;
    case 'starter.talk':
      bone('arm-r').rotation = -14;
      bone('forearm-r').rotation -= 56;
      bone('hand-r').rotation = -7 + 6 * Math.sin(phase - 0.8);
      torso.rotation += 1.5 * Math.sin(phase);
      break;
    case 'starter.think': {
      // Clear the chin before starting the next gesture, including on cold seeks.
      const end = track.startFrame + track.durationFrames;
      const lead = Math.min(Math.ceil(fps / 4), Math.floor(track.durationFrames / 3));
      const opening = lead && motions.some(m => m.startFrame === end && m.preset !== track.preset)
        ? smoothStep(1 - (end - 1 - frame) / lead) : 0;
      bone('arm-r').rotation = -4;
      bone('forearm-r').rotation = 157 + 1.5 * Math.sin(phase) - 81 * opening;
      torso.rotation -= 1.2 * Math.sin(phase - 0.5);
      break;
    }
    case 'starter.nod':
      head.y = head.rotation - 5 * accent(0, 0.22);
      torso.scaleY -= 0.017 * accent(0.23, 0.72);
      head.rotation *= 0.2;
      break;
    case 'starter.wave':
      torso.rotation += 1.8 * Math.sin(phase);
      bone('arm-r').rotation += 35;
      bone('forearm-r').rotation = -76 - 20 * Math.cos(2 * phase);
      bone('hand-r').rotation = -9 * Math.cos(2 * phase - 0.7);
      break;
  }
  // Follow the raised humerus with the shoulder, keeping the sleeve on the jacket.
  for (const side of ['l', 'r']) {
    const arm = bone('arm-' + side);
    const raised = smoothStep((Math.abs(arm.rotation) - 12) / 80);
    arm.y -= 11 * raised;
    arm.x += (side === 'l' ? 1 : -1) * 5 * raised;
  }
  torso.scaleX = 1 / torso.scaleY;
  return pose;
}

/** Sample both sides of a cut directly from the timeline, including on a cold seek. */
export function samplePresenterPose(
  motions: readonly LockedMotionClip[], track: LockedMotionClip | undefined,
  frame: number, fps: Fps, sceneDuration: number,
): { pose: PoseSample; preset: string } {
  if (!track) return { pose: {}, preset: '' };
  let pose = sample(track, frame, fps, motions);
  let preset = track.preset;
  const prior = motions.find(m => m.startFrame + m.durationFrames === track.startFrame);
  // Reserve more travel time for lifting a hand or changing seat height.
  const longMove = prior?.preset === 'starter.point-left@1.0.0' ||
    prior?.preset === 'starter.point-right@1.0.0' || track.preset === 'starter.think@1.0.0' ||
    track.preset === 'starter.sit@1.0.0' || prior?.preset === 'starter.sit@1.0.0' ||
    track.preset === 'starter.wave@1.0.0' || prior?.preset === 'starter.think@1.0.0';
  const blendFrames = Math.min(Math.ceil(fps * (longMove ? 0.46 : 0.25)), Math.floor(track.durationFrames / 3));
  const end = track.startFrame + track.durationFrames;
  if (blendFrames && track.startFrame > 0 && frame < track.startFrame + blendFrames) {
    const from = prior ? sample(prior, track.startFrame - 1, fps, motions) : {};
    const weight = smoothStep((frame - track.startFrame + 1) / blendFrames);
    const target = pose;
    pose = blendPoses(from, target, weight);
    // A hinge must open through neutral, never fold backwards through 180°.
    for (const id of ['forearm-l', 'forearm-r']) {
      const start = from[id]?.rotation ?? 0;
      const delta = (target[id]?.rotation ?? 0) - start;
      const joint = pose[id];
      if (joint && Math.abs(delta) >= 180) joint.rotation = start + delta * weight;
    }
    preset = blendAttachment(prior?.preset ?? '', preset, weight);
  } else if (blendFrames && end < sceneDuration && frame >= end - blendFrames &&
      !motions.some(m => m.startFrame === end)) {
    // Release into the bind pose when the next frame has no motion track.
    const weight = smoothStep((end - frame - 1) / blendFrames);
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
