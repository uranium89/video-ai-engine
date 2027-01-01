import type { ExpressionKind, LockedActorRecord, LockedMotionClip, LockedSceneRecord, ProjectLock } from '@video-ai-engine/contracts';
import {
  evaluateRigPose, getPresenterMotion, samplePresenterPose, STARTER_HUMANOID_SKELETON, textureKey,
  type CutoutFrame, type CutoutSkin, type CutoutSkins, type Mat2D,
} from '@video-ai-engine/rig';

export interface CutoutPart {
  readonly texture: string;
  readonly attachment: string;
  readonly rect: CutoutFrame;
  readonly matrix: Mat2D;
  readonly flipX: boolean;
  readonly fabric?: { lift: number; leftLift: number; bend: number; compression: number; lean: number };
  readonly cuff?: { matrix: Mat2D; seam: number; color: number };
}

/** Fail before starting a browser or serving any frames if the rig is incomplete. */
export function checkCutoutResources(
  lock: ProjectLock, files: Readonly<Record<string, string>>, skins: CutoutSkins = {},
): void {
  for (const scene of lock.scenes) {
    for (const actor of scene.actors) {
      const ref = actor.assetRef;
      const skin = skins[ref];
      if (!skin && !files[textureKey(ref, 0)]) continue;
      if (!skin || skin.id !== ref || skin.textures.some((_, page) => !files[textureKey(ref, page)])) {
        throw new Error(`Incomplete cutout resources for ${ref}`);
      }
      for (const motion of actor.motions) {
        if (!getPresenterMotion(motion.preset)) throw new Error(`Missing animation preset ${motion.preset}`);
      }
    }
  }
}

export function poseCutout(
  skin: CutoutSkin,
  lock: ProjectLock,
  scene: LockedSceneRecord,
  actor: LockedActorRecord,
  localFrame: number,
  expression: ExpressionKind,
  track: LockedMotionClip | undefined,
) {
  const {fps} = lock.profile;
  const speaking = lock.speech.some(sp =>
    sp.sceneId === scene.id && sp.actorId === actor.id && sp.lipSync &&
    localFrame >= sp.startFrame && localFrame < sp.startFrame + sp.durationFrames &&
    (localFrame - sp.startFrame) * sp.sampleRate < sp.sampleCount * fps,
  );
  const motion = samplePresenterPose(actor.motions, track, localFrame, fps, scene.durationFrames);
  const pose = evaluateRigPose(STARTER_HUMANOID_SKELETON, {
    seed: lock.seed, actorId: actor.id, rootX: actor.x, rootY: actor.y, rootScale: actor.scale,
    localFrame, fps, expression, mouthSchedule: actor.mouthSchedule, isSpeaking: speaking,
    baseMotion: motion,
  });
  const parts: CutoutPart[] = [];
  // Atlas rows just above the rolled cuffs, measured from the sleeve frame.
  const fabric = skin.id === 'starter.presenter-a@2.0.0' ? { seam: 380, color: 0x385bc1 }
    : skin.id === 'starter.presenter-b@2.0.0' ? { seam: 425, color: 0x087976 } : undefined;
  function add(attachment: string, matrix: Mat2D, flipX = false, cuff?: CutoutPart['cuff']) {
    const rect = skin.frames[attachment];
    if (!rect) throw new Error(`Missing ${attachment} on ${skin.id}`);
    const side = flipX ? 'l' : 'r';
    const delta = motion.pose;
    const strain = fabric && ['body', 'arm-upper', 'arm-lower', 'thigh', 'shin', 'knee'].includes(attachment)
      ? {
          leftLift: Math.min(1, Math.abs(delta['arm-l']?.rotation ?? 0) / 90),
          lift: Math.min(1, Math.abs(delta['arm-' + side]?.rotation ?? 0) / 90),
          bend: Math.tanh((delta['forearm-' + side]?.rotation ?? 0) / 80) * (flipX ? -1 : 1),
          compression: Math.tanh(4 * (1 - (delta['thigh-' + side]?.scaleY ?? 1)) +
            Math.abs(delta['shin-' + side]?.rotation ?? 0) / 90),
          lean: Math.tanh((delta.torso?.rotation ?? 0) / 10),
        } : undefined;
    parts.push({...(strain && {fabric: strain}), texture: textureKey(skin.id, rect[0]), attachment, rect, matrix, flipX, ...(cuff && {cuff})});
  }

  const seated = motion.preset === 'starter.sit@1.0.0';
  const farArm = (bone: string) => ['arm-l', 'forearm-l', 'hand-l'].includes(bone);
  // Bring the far arm forward to rest on the knee when seated.
  const slots = seated ? [...pose.slots].sort((a, b) =>
    Number(farArm(a.bone)) - Number(farArm(b.bone))) : pose.slots;
  for (const slot of slots) {
    if (slot.attachment === 'arm-upper') {
      const elbow = pose.boneWorldMatrices[slot.bone.replace('arm-', 'forearm-')];
      if (fabric && elbow) add('arm-upper', slot.worldMatrix, slot.bone.endsWith('-l'), { matrix: elbow, ...fabric });
      continue;
    }
    // The knee covers the whole thigh only at the bottom of a sit.
    if (seated && slot.attachment === 'thigh' && (motion.pose[slot.bone]?.scaleY ?? 1) < 0.3) continue;
    const left = slot.bone.endsWith('-l');
    let part = slot.attachment;
    if (slot.id === 'body') {
      const pelvis = pose.boneWorldMatrices.pelvis;
      if (pelvis) add('waist', pelvis);
    }
    // Keep the head silhouette fixed while expression layers change independently.
    if (slot.id === 'head-base') part = 'head';
    if (slot.id === 'eyes' && !pose.blinking && expression !== 'neutral') part = `eyes-${expression}`;
    if (part === 'hand') {
      if (motion.preset === (left ? 'starter.point-left@1.0.0' : 'starter.point-right@1.0.0')
          || (!left && motion.preset === 'starter.think@1.0.0')) part = 'point';
      if (!left && motion.preset === 'starter.talk@1.0.0') part = 'palm';
      if (!left && motion.preset === 'starter.wave@1.0.0') part = 'wave';
    }
    add(part, slot.worldMatrix, part === 'foot' && skin.flipFoot ? !left : left);
    if (!fabric && part === 'arm-lower') {
      // Rolled sleeves sit in front of the elbow, even when the forearm bends.
      const sleeve = pose.boneWorldMatrices[left ? 'arm-l' : 'arm-r'];
      if (sleeve) add('arm-upper', sleeve, left);
    }
    if (part === 'body' && seated) {
      for (const side of ['l', 'r']) {
        const knee = pose.boneWorldMatrices['shin-' + side];
        if (knee) add('knee', knee, side === 'l');
      }
    }
  }
  return {parts, blinking: pose.blinking, mouth: pose.mouth};
}
