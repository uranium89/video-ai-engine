import { sampleNarration } from './narration.js';
import { morphProps } from './morph.js';
import { sampleChart } from './chart-motion.js';
import type {
  ExpressionKind,
  Frame,
  LockedActorRecord,
  LockedMouthKey,
  LockedPrimitiveBase,
  LockedProp,
  LockedSceneRecord,
  MouthState,
  ProjectLock,
} from '@video-ai-engine/contracts';
import {
  evaluateCamera,
  evaluateTransition,
  textureKey,
  type CutoutSkins,
  type CameraSample,
  type TransitionSample,
} from '@video-ai-engine/rig';
import { poseCutout, type CutoutPart } from './cutout.js';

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
  readonly parts?: readonly CutoutPart[];
  readonly blinking?: boolean;
}

export interface EvaluatedSceneState {
  readonly autoDirected?: boolean;
  readonly traceProgress?: number;
  readonly directedExplainer?: boolean;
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

function collectSceneAssetRefs(scene: LockedSceneRecord, skins: CutoutSkins): string[] {
  const refs = new Set<string>();
  refs.add(scene.backgroundRef);
  for (const prop of scene.props ?? []) refs.add(prop.asset);
  for (const actor of scene.actors) {
    const skin = skins[actor.assetRef];
    if (skin) skin.textures.forEach((_, page) => refs.add(textureKey(actor.assetRef, page)));
    else refs.add(actor.assetRef);
  }
  return [...refs].sort();
}

// Each sparse key inherits the preceding pose. Sampling never depends on playback order.
function sampleProp(sceneId: string, prop: LockedProp, frame: number): LockedPrimitiveBase {
  let start = 0;
  let x = prop.position[0];
  let y = prop.position[1];
  let scale = prop.scale;
  let rotation = prop.rotation ?? 0;
  let opacity = prop.opacity ?? 1;
  for (const key of prop.keyframes ?? []) {
    const t = Math.min(1, (frame - start) / (key.frame - start));
    const mix = (from: number, to?: number) =>
      to === undefined ? from : t === 1 ? to : from + (to - from) * t;
    x = mix(x, key.position?.[0]);
    y = mix(y, key.position?.[1]);
    scale = mix(scale, key.scale);
    rotation = mix(rotation, key.rotation);
    opacity = mix(opacity, key.opacity);
    if (frame <= key.frame) break;
    start = key.frame;
  }
  return {
    kind: 'prop', id: `${sceneId}:prop:${prop.id}`, z: 100 + prop.z,
    assetRef: prop.asset, x, y, rotation, opacity, anchor: prop.anchor,
    width: prop.bounds.width * scale, height: prop.bounds.height * scale,
  };
}

// Map the five narrated beats onto the trace's animation clock.
export function traceTime(frame: number, duration: number, starts: readonly number[]): number {
  if (starts.length !== 5) return frame / Math.max(1,duration-1);
  let from=0, phase=0;
  const phases = [0.055,0.16,0.4,0.7,0.79,1];
  for (const [i,to] of [...starts,duration-1].entries()) {
    const next = phases[i] ?? 1;
    if (frame < to) return phase + (frame-from)/(to-from)*(next-phase);
    from=to;
    phase=next;
  }
  return 1;
}

function evaluateScene(
  scene: LockedSceneRecord,
  localFrame: number,
  lock: ProjectLock,
  skins: CutoutSkins,
): EvaluatedSceneState {
  const { width, height, fps } = lock.profile;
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
      const expression = sampleExpression(actor, clampedLocal);
      const track = actor.motions.find(m =>
        clampedLocal >= m.startFrame && clampedLocal < m.startFrame + m.durationFrames);
      const activeMotion = track?.preset ?? null;
      const skin = skins[actor.assetRef];
      if (skin) {
        return {
          id: actor.id, assetRef: actor.assetRef, x: actor.x, y: actor.y, scale: actor.scale,
          z: actor.z, bobY: 0, expression, activeMotion,
          ...poseCutout(skin, lock, scene, actor, clampedLocal, expression, track),
        };
      }
      const mouth = sampleMouth(actor.mouthSchedule, clampedLocal);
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

  const primitives = [
    ...(scene.template === 'chart' ? sampleChart(scene, clampedLocal, fps) : scene.primitives),
    ...(scene.props ?? []).map(prop => sampleProp(scene.id, prop, clampedLocal)),
  ].sort(
    (a, b) => a.z - b.z || a.id.localeCompare(b.id),
  );

  const sampled = sampleNarration(scene,clampedLocal,fps,camera,primitives);
  const activeCaption =
    scene.captions.find((c) => clampedLocal >= c.startFrame && clampedLocal < c.endFrame)?.text ??
    null;

  return {
    ...(scene.props?.some(p=>p.id==='trace-loop') ? {
      traceProgress: traceTime(clampedLocal,scene.durationFrames,
        lock.speech.filter(s=>s.sceneId===scene.id).map(s=>s.startFrame).sort((a,b)=>a-b)),
    } : {}),
    autoDirected: sampled.auto,
    directedExplainer: sampled.auto || (scene.props ?? []).some(prop =>
      (prop.id.startsWith('slot-') || prop.id.startsWith('morph-')) && prop.asset.startsWith('explainer.') && (prop.keyframes?.length ?? 0) > 2),
    sceneId: scene.id,
    template: scene.template,
    localFrame: clampedLocal,
    durationFrames: scene.durationFrames,
    backgroundRef: scene.backgroundRef,
    camera:sampled.camera,
    primitives:sampled.primitives,
    actors,
    caption: activeCaption,
    assetRefs: collectSceneAssetRefs(scene, skins),
  };
}

/**
 * Pure, deterministic frame evaluator consuming an immutable ProjectLock.
 * Shared between export RenderWorker and offline loopback preview (BR-M4-004, BR-M4-006).
 */
export function evaluateLockedFrame(lock: ProjectLock, frame: Frame, skins: CutoutSkins = {}): LockedFrameState {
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
  let current = evaluateScene(active, localFrame, lock, skins);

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
        lock,
        skins,
      );
    }
  }

  if (previous && transition.kind === 'crossfade') {
    ({previous,current} = morphProps(previous,current,transition.progress));
  }
  const nextScene = lock.scenes[activeIdx + 1];
  const nextSceneAssetRefs = nextScene !== undefined ? collectSceneAssetRefs(nextScene, skins) : [];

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
