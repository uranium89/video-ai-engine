import type { ExpressionKind, Fps, LockedMouthKey, MouthState } from '@video-ai-engine/contracts';
import { expressionBrowAttachment, expressionMouthFallback, isBlinkFrame, sampleMouthSchedule } from './face.js';
import { composeTRS, IDENTITY_MAT2D, isFiniteMat2D, multiplyMat2D, type Mat2D } from './math.js';
import { blendPoses, emptyBoneDelta, sampleMotionClip, type MotionClip, type PoseSample } from './motion.js';
import {
  RigValidationError,
  sortSlotsByDrawOrder,
  validateAndSortSkeleton,
  type SkeletonDefinition,
} from './skeleton.js';

export interface EvaluatedSlot {
  readonly id: string;
  readonly bone: string;
  readonly z: number;
  readonly attachment: string;
  readonly worldMatrix: Mat2D;
}

export interface EvaluatedRigPose {
  readonly boneWorldMatrices: Readonly<Record<string, Mat2D>>;
  readonly slots: readonly EvaluatedSlot[];
  readonly expression: ExpressionKind;
  readonly mouth: MouthState;
  readonly blinking: boolean;
}

export interface RigEvalInput {
  readonly seed: number;
  readonly actorId: string;
  readonly rootX: number;
  readonly rootY: number;
  readonly rootScale: number;
  readonly localFrame: number;
  readonly fps: Fps;
  readonly baseMotion?: {readonly pose: PoseSample} | {
    readonly clip: MotionClip;
    readonly startFrame: number;
    readonly durationFrames: number;
  };
  readonly additiveMotion?: {
    readonly clip: MotionClip;
    readonly startFrame: number;
    readonly durationFrames: number;
    readonly weight?: number;
  };
  readonly expression: ExpressionKind;
  readonly mouthSchedule?: readonly LockedMouthKey[];
  readonly isSpeaking?: boolean;
}

/**
 * Pure FK rig evaluator implementing exact layer precedence per docs/ANIMATION.md §1 & BR-M2-001/002/003:
 * bind pose -> base motion -> additive gesture -> expression slots -> lip-sync mouth -> root world transform.
 */
export function evaluateRigPose(skeleton: SkeletonDefinition, input: RigEvalInput): EvaluatedRigPose {
  const orderedBones = validateAndSortSkeleton(skeleton);

  let pose: PoseSample = {};
  if (input.baseMotion && 'pose' in input.baseMotion) {
    pose = input.baseMotion.pose;
  } else if (input.baseMotion !== undefined) {
    const clipLocal = input.localFrame - input.baseMotion.startFrame;
    pose = sampleMotionClip(
      input.baseMotion.clip,
      clipLocal,
      input.fps,
      input.baseMotion.durationFrames,
    );
  }

  if (input.additiveMotion !== undefined) {
    const addLocal = input.localFrame - input.additiveMotion.startFrame;
    const addPose = sampleMotionClip(
      input.additiveMotion.clip,
      addLocal,
      input.fps,
      input.additiveMotion.durationFrames,
    );
    const weight = input.additiveMotion.weight ?? 1;
    pose = blendPoses(pose, addPose, weight);
  }

  const rootMatrix = composeTRS(input.rootX, input.rootY, 0, input.rootScale, input.rootScale);
  const worldMap: Record<string, Mat2D> = {};

  for (const bone of orderedBones) {
    const delta = pose[bone.id] ?? emptyBoneDelta();
    const localMat = composeTRS(
      bone.x + delta.x,
      bone.y + delta.y,
      bone.rotation + delta.rotation,
      (bone.scaleX ?? 1) * delta.scaleX,
      (bone.scaleY ?? 1) * delta.scaleY,
    );
    const parentMat = bone.parent === null ? rootMatrix : (worldMap[bone.parent] ?? IDENTITY_MAT2D);
    const worldMat = multiplyMat2D(parentMat, localMat);
    if (!isFiniteMat2D(worldMat)) {
      throw new RigValidationError(`Non-finite world matrix computed for bone "${bone.id}".`);
    }
    worldMap[bone.id] = worldMat;
  }

  const blinking = isBlinkFrame(input.seed, input.actorId, input.localFrame, input.fps);
  const mouth: MouthState =
    input.isSpeaking && input.mouthSchedule !== undefined && input.mouthSchedule.length > 0
      ? sampleMouthSchedule(input.mouthSchedule, input.localFrame)
      : expressionMouthFallback(input.expression);

  const slots: EvaluatedSlot[] = sortSlotsByDrawOrder(skeleton.slots).map((slot) => {
    let attachment = slot.attachment;
    if (slot.id === 'eyes') {
      attachment = blinking ? 'eyes-blink' : 'eyes-open';
    } else if (slot.id === 'brows') {
      attachment = expressionBrowAttachment(input.expression);
    } else if (slot.id === 'mouth') {
      attachment = `mouth-${mouth}`;
    } else if (slot.id === 'head-base') {
      attachment = `head-${input.expression}`;
    }
    return {
      id: slot.id,
      bone: slot.bone,
      z: slot.z,
      attachment,
      worldMatrix: worldMap[slot.bone] ?? rootMatrix,
    };
  });

  return {
    boneWorldMatrices: worldMap,
    slots,
    expression: input.expression,
    mouth,
    blinking,
  };
}
