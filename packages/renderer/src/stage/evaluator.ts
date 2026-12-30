import type { ChartContent, Fps, Frame, TransitionKind } from '@video-ai-engine/contracts';
import { transitionProgress } from '@video-ai-engine/timeline';

export interface StageActorPlan {
  readonly id: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly z: number;
  readonly talkingRanges: readonly { readonly startFrame: number; readonly endFrame: number }[];
}

export interface StageCaptionPlan {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly text: string;
}

export interface StageScenePlan {
  readonly id: string;
  readonly template: 'presenter' | 'chart';
  readonly globalStartFrame: number;
  readonly durationFrames: number;
  readonly backgroundRef: string;
  readonly transition: {
    readonly kind: TransitionKind;
    readonly durationFrames: number;
  };
  readonly heading: string;
  readonly body?: string;
  readonly actors: readonly StageActorPlan[];
  readonly chart?: ChartContent;
  readonly captions: readonly StageCaptionPlan[];
}

export interface StageRenderPlan {
  readonly projectId: string;
  readonly seed: number;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly totalFrames: number;
  readonly scenes: readonly StageScenePlan[];
}

export interface StageActorState {
  readonly id: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly z: number;
  readonly isTalking: boolean;
}

export interface StageChartBarState {
  readonly label: string;
  readonly value: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StageSceneState {
  readonly sceneId: string;
  readonly template: 'presenter' | 'chart';
  readonly localFrame: number;
  readonly backgroundRef: string;
  readonly heading: string;
  readonly body: string | null;
  readonly actors: readonly StageActorState[];
  readonly chartTitle: string | null;
  readonly chartYLabel: string | null;
  readonly chartUnit: string | null;
  readonly chartBars: readonly StageChartBarState[];
  readonly caption: string | null;
}

export interface StageFrameState {
  readonly frame: Frame;
  readonly current: StageSceneState;
  readonly previous: StageSceneState | null;
  readonly transitionAlpha: number; // 1 = fully current scene
}

function evaluateSingleScene(
  scene: StageScenePlan,
  localFrame: number,
  width: number,
  height: number,
  fps: Fps,
): StageSceneState {
  const clampedLocal = Math.max(0, Math.min(scene.durationFrames - 1, localFrame));
  const safeMarginX = Math.round(width * 0.05);
  const safeMarginY = Math.round(height * 0.05);

  const actors: StageActorState[] = [...scene.actors]
    .sort((a, b) => a.z - b.z || a.id.localeCompare(b.id))
    .map((a) => {
      const isTalking = a.talkingRanges.some(
        (r) => clampedLocal >= r.startFrame && clampedLocal < r.endFrame,
      );
      const tSec = clampedLocal / fps;
      // Subtle deterministic idle breathing + talk bob (pure function of frame).
      const bobY = isTalking
        ? Math.sin(tSec * Math.PI * 6) * 5
        : Math.sin(tSec * Math.PI * 1.5) * 2;
      return {
        id: a.id,
        assetRef: a.assetRef,
        x: a.x,
        y: a.y + bobY,
        scale: a.scale,
        z: a.z,
        isTalking,
      };
    });

  let chartBars: StageChartBarState[] = [];
  let chartTitle: string | null = null;
  let chartYLabel: string | null = null;
  let chartUnit: string | null = null;
  if (scene.chart !== undefined) {
    chartTitle = scene.chart.heading;
    chartYLabel = scene.chart.yLabel;
    chartUnit = scene.chart.unit;
    const areaX = safeMarginX + 140;
    const areaY = safeMarginY + 180;
    const areaW = width - areaX - safeMarginX - 80;
    const areaH = height - areaY - safeMarginY - 170;
    const maxAbs = Math.max(
      1,
      ...scene.chart.series.map((s) => Math.abs(s.value)),
    );
    const count = Math.max(1, scene.chart.series.length);
    const slotW = areaW / count;
    const barW = Math.min(220, Math.round(slotW * 0.52));
    const revealProgress = Math.min(1, clampedLocal / Math.max(1, Math.round(fps * 0.8)));

    chartBars = scene.chart.series.map((pt, idx) => {
      const barH = Math.round((Math.max(0, pt.value) / maxAbs) * areaH * revealProgress);
      const cx = areaX + slotW * idx + slotW * 0.5;
      return {
        label: pt.label,
        value: pt.value,
        x: Math.round(cx - barW / 2),
        y: Math.round(areaY + areaH - barH),
        width: barW,
        height: barH,
      };
    });
  }

  const activeCaption =
    scene.captions.find((c) => clampedLocal >= c.startFrame && clampedLocal < c.endFrame)?.text ??
    null;

  return {
    sceneId: scene.id,
    template: scene.template,
    localFrame: clampedLocal,
    backgroundRef: scene.backgroundRef,
    heading: scene.heading,
    body: scene.body ?? null,
    actors,
    chartTitle,
    chartYLabel,
    chartUnit,
    chartBars,
    caption: activeCaption,
  };
}

/**
 * Pure fixed-clock evaluator for M1 stage frames.
 * Zero wall-clock, zero ticker, zero mutation. Traces to BR-M1-006.
 */
export function evaluateStageFrame(plan: StageRenderPlan, frame: Frame): StageFrameState {
  const { width, height, fps } = plan.profile;
  const clampedFrame = Math.max(0, Math.min(plan.totalFrames - 1, Math.floor(frame)));

  let activeIdx = 0;
  for (let i = 0; i < plan.scenes.length; i++) {
    const s = plan.scenes[i];
    if (s === undefined) continue;
    if (
      clampedFrame >= s.globalStartFrame &&
      clampedFrame < s.globalStartFrame + s.durationFrames
    ) {
      activeIdx = i;
      break;
    }
  }

  const active = plan.scenes[activeIdx];
  if (active === undefined) {
    throw new Error('StageRenderPlan contains no scenes');
  }
  const localFrame = clampedFrame - active.globalStartFrame;
  const current = evaluateSingleScene(active, localFrame, width, height, fps);

  let previous: StageSceneState | null = null;
  let transitionAlpha = 1;
  if (
    activeIdx > 0 &&
    active.transition.kind === 'crossfade' &&
    active.transition.durationFrames > 0 &&
    localFrame < active.transition.durationFrames
  ) {
    const prevScene = plan.scenes[activeIdx - 1];
    if (prevScene !== undefined) {
      previous = evaluateSingleScene(
        prevScene,
        prevScene.durationFrames - 1,
        width,
        height,
        fps,
      );
      transitionAlpha = transitionProgress(localFrame, active.transition.durationFrames);
    }
  }

  return {
    frame: clampedFrame,
    current,
    previous,
    transitionAlpha,
  };
}
