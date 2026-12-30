import { describe, expect, it } from 'vitest';
import { evaluateStageFrame, type StageRenderPlan } from './evaluator.js';

const samplePlan: StageRenderPlan = {
  projectId: 'test',
  seed: 42,
  profile: { width: 1920, height: 1080, fps: 30 },
  totalFrames: 300,
  scenes: [
    {
      id: 'intro',
      template: 'presenter',
      globalStartFrame: 0,
      durationFrames: 180,
      backgroundRef: 'starter.studio@1.0.0',
      transition: { kind: 'cut', durationFrames: 0 },
      heading: 'Hello',
      body: 'Body text',
      actors: [
        {
          id: 'host',
          assetRef: 'starter.presenter-a@1.0.0',
          x: 460,
          y: 970,
          scale: 0.8,
          z: 1,
          talkingRanges: [{ startFrame: 10, endFrame: 170 }],
        },
      ],
      captions: [{ startFrame: 10, endFrame: 60, text: 'Let us compare' }],
    },
    {
      id: 'chart',
      template: 'chart',
      globalStartFrame: 180,
      durationFrames: 120,
      backgroundRef: 'starter.finance-grid@1.0.0',
      transition: { kind: 'crossfade', durationFrames: 15 },
      heading: 'Growth',
      actors: [],
      chart: {
        kind: 'chart',
        heading: 'Growth',
        yLabel: 'Value',
        unit: 'points',
        chartType: 'bar',
        series: [
          { label: 'A', value: 100 },
          { label: 'B', value: 120 },
        ],
      },
      captions: [],
    },
  ],
};

describe('BR-M1-006: pure fixed-clock stage evaluator', () => {
  it('returns identical state across reverse seek and repeated calls', () => {
    const f20a = evaluateStageFrame(samplePlan, 20);
    const f240 = evaluateStageFrame(samplePlan, 240);
    const f20b = evaluateStageFrame(samplePlan, 20);
    expect(f20a).toEqual(f20b);
    expect(f20a.current.sceneId).toBe('intro');
    expect(f20a.current.caption).toBe('Let us compare');
    expect(f20a.current.actors[0]?.isTalking).toBe(true);
    expect(f240.current.sceneId).toBe('chart');
    expect(f240.current.chartBars).toHaveLength(2);
  });

  it('computes crossfade transition boundaries accurately at scene handoff', () => {
    const at179 = evaluateStageFrame(samplePlan, 179);
    expect(at179.current.sceneId).toBe('intro');
    expect(at179.previous).toBeNull();
    expect(at179.transitionAlpha).toBe(1);

    const at180 = evaluateStageFrame(samplePlan, 180);
    expect(at180.current.sceneId).toBe('chart');
    expect(at180.previous?.sceneId).toBe('intro');
    expect(at180.transitionAlpha).toBe(0);

    const at187 = evaluateStageFrame(samplePlan, 187);
    expect(at187.transitionAlpha).toBeCloseTo(0.5);

    const at194 = evaluateStageFrame(samplePlan, 194);
    expect(at194.transitionAlpha).toBe(1);

    const at195 = evaluateStageFrame(samplePlan, 195);
    expect(at195.previous).toBeNull();
    expect(at195.transitionAlpha).toBe(1);
  });

  it('sorts actors deterministically by z then id', () => {
    const plan: StageRenderPlan = {
      ...samplePlan,
      scenes: [
        {
          ...samplePlan.scenes[0]!,
          actors: [
            { id: 'b', assetRef: 'a@1.0.0', x: 100, y: 100, scale: 1, z: 2, talkingRanges: [] },
            { id: 'z', assetRef: 'a@1.0.0', x: 100, y: 100, scale: 1, z: 1, talkingRanges: [] },
            { id: 'a', assetRef: 'a@1.0.0', x: 100, y: 100, scale: 1, z: 1, talkingRanges: [] },
          ],
        },
      ],
    };
    const state = evaluateStageFrame(plan, 0);
    expect(state.current.actors.map((a) => a.id)).toEqual(['a', 'z', 'b']);
  });
});
