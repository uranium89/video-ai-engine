import { describe, expect, it } from 'vitest';
import type { ProjectProfile, SceneSource } from '@video-ai-engine/contracts';
import { expandSceneTemplate, TemplateOverflowError } from './index.js';

const PROFILE: ProjectProfile = { width: 1920, height: 1080, fps: 30 };

function baseScene(overrides: Partial<SceneSource>): SceneSource {
  return {
    id: 's1',
    durationFrames: 120,
    template: 'title',
    background: 'starter.studio@1.0.0',
    actors: [],
    motions: [],
    expressions: [],
    speech: [],
    camera: {
      preset: 'starter.camera-static@1.0.0',
      startFrame: 0,
      durationFrames: 120,
      from: { center: [960, 540], zoom: 1 },
      to: { center: [960, 540], zoom: 1 },
    },
    transition: { kind: 'cut', durationFrames: 0 },
    content: { kind: 'title', heading: 'Hello World' },
    ...overrides,
  };
}

describe('BR-M2-006: six template expanders', () => {
  it('expands presenter, dialogue, title, comparison, chart (bar/line), and diagram', () => {
    const presenter = expandSceneTemplate(
      baseScene({
        template: 'presenter',
        actors: [{ id: 'a', asset: 'starter.presenter-a@1.0.0', position: [420, 960], scale: 0.8, z: 1 }],
        content: { kind: 'presenter', heading: 'Intro', body: 'Welcome to the briefing.' },
      }),
      PROFILE,
    );
    expect(presenter.some((p) => p.kind === 'actor')).toBe(true);
    expect(presenter.some((p) => p.kind === 'text')).toBe(true);

    const dialogue = expandSceneTemplate(
      baseScene({
        template: 'dialogue',
        actors: [
          { id: 'a', asset: 'starter.presenter-a@1.0.0', position: [420, 960], scale: 0.8, z: 1 },
          { id: 'b', asset: 'starter.presenter-b@1.0.0', position: [1480, 960], scale: 0.8, z: 1 },
        ],
        content: { kind: 'dialogue', heading: 'Q&A' },
      }),
      PROFILE,
    );
    expect(dialogue.filter((p) => p.kind === 'actor').length).toBe(2);

    const title = expandSceneTemplate(baseScene({}), PROFILE);
    expect(title.some((p) => p.id === 's1:heading')).toBe(true);

    const comparison = expandSceneTemplate(
      baseScene({
        template: 'comparison',
        content: {
          kind: 'comparison',
          heading: 'Compare',
          items: [
            { label: 'Plan A', value: 100, unit: 'pts' },
            { label: 'Plan B', value: 120, unit: 'pts' },
          ],
        },
      }),
      PROFILE,
    );
    expect(comparison.filter((p) => p.id.startsWith('s1:col:') && p.kind === 'rect').length).toBe(2);

    const barChart = expandSceneTemplate(
      baseScene({
        template: 'chart',
        content: {
          kind: 'chart',
          heading: 'Signed Bar',
          yLabel: 'Delta',
          unit: 'pts',
          chartType: 'bar',
          series: [
            { label: 'Q1', value: -20 },
            { label: 'Q2', value: 50 },
          ],
        },
      }),
      PROFILE,
    );
    expect(barChart.filter((p) => p.kind === 'rect').length).toBe(2);

    const lineChart = expandSceneTemplate(
      baseScene({
        template: 'chart',
        content: {
          kind: 'chart',
          heading: 'Line',
          yLabel: 'Value',
          unit: 'pts',
          chartType: 'line',
          series: [
            { label: 'A', value: 10 },
            { label: 'B', value: 30 },
            { label: 'C', value: 25 },
          ],
        },
      }),
      PROFILE,
    );
    expect(lineChart.filter((p) => p.kind === 'circle').length).toBe(3);

    const diagram = expandSceneTemplate(
      baseScene({
        template: 'diagram',
        content: {
          kind: 'diagram',
          heading: 'Flow',
          nodes: [
            { id: 'n1', label: 'Start' },
            { id: 'n2', label: 'End' },
          ],
          edges: [{ from: 'n1', to: 'n2' }],
        },
      }),
      PROFILE,
    );
    expect(diagram.filter((p) => p.id.startsWith('s1:node:') && p.kind === 'rect').length).toBe(2);
    expect(diagram.filter((p) => p.id.startsWith('s1:edge:')).length).toBe(1);
  });

  it('throws TEMPLATE_OVERFLOW on mismatched comparison units or excessive text', () => {
    expect(() =>
      expandSceneTemplate(
        baseScene({
          template: 'comparison',
          content: {
            kind: 'comparison',
            heading: 'Bad units',
            items: [
              { label: 'A', value: 10, unit: 'USD' },
              { label: 'B', value: 20, unit: 'EUR' },
            ],
          },
        }),
        PROFILE,
      ),
    ).toThrow(TemplateOverflowError);

    expect(() =>
      expandSceneTemplate(
        baseScene({
          template: 'title',
          content: {
            kind: 'title',
            heading: 'A'.repeat(400),
          },
        }),
        PROFILE,
      ),
    ).toThrow(TemplateOverflowError);
  });
});
