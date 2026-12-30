import type {
  ExpressionKind,
  Frame,
  LockedActorRecord,
  LockedMouthKey,
  LockedPrimitiveBase,
  LockedSceneRecord,
  MouthState,
  ProjectLock,
} from '@video-ai-engine/contracts';
import {
  evaluateCamera,
  evaluateTransition,
  type CameraSample,
  type TransitionSample,
} from '@video-ai-engine/rig';

export interface EvaluatedActorState {
  readonly id: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly z: number;
  readonly mouth: MouthState;
  readonly expression: ExpressionKind;
  readonly activeMotion: string | null;
  readonly bobY: number;
}

export interface EvaluatedSceneState {
  readonly sceneId: string;
  readonly template: LockedSceneRecord['template'];
  readonly localFrame: number;
  readonly durationFrames: number;
  readonly backgroundRef: string;
  readonly camera: CameraSample;
  readonly primitives: readonly LockedPrimitiveBase[];
  readonly actors: readonly EvaluatedActorState[];
  readonly caption: string | null;
  readonly assetRefs: readonly string[];
}

export interface LockedFrameState {
  readonly frame: Frame;
  readonly totalFrames: number;
  readonly width: number;
  readonly height: number;
  readonly fps: ProjectLock['profile']['fps'];
  readonly current: EvaluatedSceneState;
  readonly previous: EvaluatedSceneState | null;
  readonly transition: TransitionSample;
  readonly nextSceneAssetRefs: readonly string[];
}

function sampleMouth(schedule: readonly LockedMouthKey[], localFrame: number): MouthState {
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

function sampleExpression(actor: LockedActorRecord, localFrame: number): ExpressionKind {
  for (const span of actor.expressions) {
    if (localFrame >= span.startFrame && localFrame < span.startFrame + span.durationFrames) {
      return span.expression;
    }
  }
  return 'neutral';
}

function sampleMotion(actor: LockedActorRecord, localFrame: number): string | null {
  for (const clip of actor.motions) {
    if (localFrame >= clip.startFrame && localFrame < clip.startFrame + clip.durationFrames) {
      return clip.preset;
    }
  }
  return null;
}

function collectSceneAssetRefs(scene: LockedSceneRecord): string[] {
  const refs = new Set<string>();
  refs.add(scene.backgroundRef);
  for (const actor of scene.actors) {
    refs.add(actor.assetRef);
  }
  return [...refs].sort();
}

function evaluateScene(
  scene: LockedSceneRecord,
  localFrame: number,
  width: number,
  height: number,
  fps: ProjectLock['profile']['fps'],
): EvaluatedSceneState {
  const clampedLocal = Math.max(0, Math.min(scene.durationFrames - 1, localFrame));
  const camera = evaluateCamera(
    {
      preset: scene.camera.preset,
      startFrame: scene.camera.startFrame,
      durationFrames: scene.camera.durationFrames,
      from: scene.camera.from,
      to: scene.camera.to,
      viewportWidth: width,
      viewportHeight: height,
    },
    clampedLocal,
  );

  const tSec = clampedLocal / fps;
  const actors: EvaluatedActorState[] = [...scene.actors]
    .sort((a, b) => a.z - b.z || a.id.localeCompare(b.id))
    .map((actor) => {
      const mouth = sampleMouth(actor.mouthSchedule, clampedLocal);
      const expression = sampleExpression(actor, clampedLocal);
      const activeMotion = sampleMotion(actor, clampedLocal);
      const isTalking = mouth !== 'rest' && mouth !== 'closed';
      const bobY = isTalking
        ? Math.sin(tSec * Math.PI * 6) * 4
        : Math.sin(tSec * Math.PI * 1.5) * 1.5;
      return {
        id: actor.id,
        assetRef: actor.assetRef,
        x: actor.x,
        y: actor.y,
        scale: actor.scale,
        z: actor.z,
        mouth,
        expression,
        activeMotion,
        bobY,
      };
    });

  const primitives = [...scene.primitives].sort(
    (a, b) => a.z - b.z || a.id.localeCompare(b.id),
  );

  const activeCaption =
    scene.captions.find((c) => clampedLocal >= c.startFrame && clampedLocal < c.endFrame)?.text ??
    null;

  return {
    sceneId: scene.id,
    template: scene.template,
    localFrame: clampedLocal,
    durationFrames: scene.durationFrames,
    backgroundRef: scene.backgroundRef,
    camera,
    primitives,
    actors,
    caption: activeCaption,
    assetRefs: collectSceneAssetRefs(scene),
  };
}

/**
 * Pure, deterministic frame evaluator consuming an immutable ProjectLock.
 * Shared between export RenderWorker and offline loopback preview (BR-M4-004, BR-M4-006).
 */
export function evaluateLockedFrame(lock: ProjectLock, frame: Frame): LockedFrameState {
  if (lock.scenes.length === 0) {
    throw new Error('ProjectLock contains no scenes.');
  }
  const { width, height, fps } = lock.profile;
  const clampedFrame = Math.max(0, Math.min(lock.totalFrames - 1, Math.floor(frame)));

  let activeIdx = lock.scenes.length - 1;
  for (let i = 0; i < lock.scenes.length; i++) {
    const scene = lock.scenes[i];
    if (scene === undefined) continue;
    if (
      clampedFrame >= scene.globalStartFrame &&
      clampedFrame < scene.globalStartFrame + scene.durationFrames
    ) {
      activeIdx = i;
      break;
    }
  }

  const active = lock.scenes[activeIdx];
  if (active === undefined) {
    throw new Error(`Unable to resolve scene at frame ${clampedFrame}`);
  }
  const localFrame = clampedFrame - active.globalStartFrame;
  const current = evaluateScene(active, localFrame, width, height, fps);

  const transition = evaluateTransition(
    active.transition.kind,
    active.transition.durationFrames,
    localFrame,
    width,
  );

  let previous: EvaluatedSceneState | null = null;
  if (transition.active && activeIdx > 0 && transition.previousAlpha > 0) {
    const prevScene = lock.scenes[activeIdx - 1];
    if (prevScene !== undefined) {
      previous = evaluateScene(
        prevScene,
        prevScene.durationFrames - 1,
        width,
        height,
        fps,
      );
    }
  }

  const nextScene = lock.scenes[activeIdx + 1];
  const nextSceneAssetRefs = nextScene !== undefined ? collectSceneAssetRefs(nextScene) : [];

  return {
    frame: clampedFrame,
    totalFrames: lock.totalFrames,
    width,
    height,
    fps,
    current,
    previous,
    transition,
    nextSceneAssetRefs,
  };
}
