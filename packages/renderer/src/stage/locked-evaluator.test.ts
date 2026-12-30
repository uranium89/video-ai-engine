import { describe, expect, it } from 'vitest';
import type { ProjectLock } from '@video-ai-engine/contracts';
import { evaluateLockedFrame } from './locked-evaluator.js';

function makeLockFixture(): ProjectLock {
  return {
    version: 1,
    lockHash: '0'.repeat(64),
    sourceHash: '1'.repeat(64),
    compilerVersion: '1.0.0',
    templateVersion: '1.0.0',
    projectId: 'eval-test',
    seed: 42,
    profile: { width: 1920, height: 1080, fps: 30 },
    totalFrames: 90,
    totalSamples: 144000,
    assets: [],
    speech: [],
    scenes: [
      {
        id: 'scene-1',
        template: 'presenter',
        globalStartFrame: 0,
        durationFrames: 45,
        backgroundRef: 'starter.studio@1.0.0',
        transition: { kind: 'cut', durationFrames: 0 },
        camera: {
          preset: 'starter.camera-slow-push@1.0.0',
          startFrame: 0,
          durationFrames: 45,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [960, 540], zoom: 1.1 },
        },
        primitives: [
          { id: 'bg', kind: 'background', z: 0, assetRef: 'starter.studio@1.0.0', width: 1920, height: 1080 },
          { id: 'title', kind: 'text', z: 10, x: 100, y: 100, maxWidth: 800, text: 'Hello', fontSize: 48, align: 'left', color: '#ffffff', weight: 'bold' },
        ],
        actors: [
          {
            id: 'host',
            assetRef: 'starter.presenter-a@1.0.0',
            x: 400,
            y: 960,
            scale: 0.8,
            z: 2,
            motions: [{ preset: 'starter.talk@1.0.0', startFrame: 0, durationFrames: 45 }],
            expressions: [{ expression: 'happy', startFrame: 0, durationFrames: 45 }],
            mouthSchedule: [
              { frame: 0, mouth: 'rest' },
              { frame: 10, mouth: 'open' },
              { frame: 20, mouth: 'wide' },
              { frame: 30, mouth: 'closed' },
            ],
          },
        ],
        captions: [
          { startFrame: 5, endFrame: 25, text: 'First caption' },
          { startFrame: 25, endFrame: 44, text: 'Second caption' },
        ],
      },
      {
        id: 'scene-2',
        template: 'title',
        globalStartFrame: 45,
        durationFrames: 45,
        backgroundRef: 'starter.abstract-tech@1.0.0',
        transition: { kind: 'crossfade', durationFrames: 15 },
        camera: {
          preset: 'starter.camera-static@1.0.0',
          startFrame: 0,
          durationFrames: 45,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [960, 540], zoom: 1 },
        },
        primitives: [],
        actors: [],
        captions: [],
      },
    ],
  };
}

describe('BR-M4-004 & BR-M4-006: evaluateLockedFrame', () => {
  it('returns identical state on random seek vs sequential evaluation', () => {
    const lock = makeLockFixture();
    const seq = [0, 10, 22, 44, 50, 89].map((f) => evaluateLockedFrame(lock, f));
    const rand = [89, 22, 0, 50, 44, 10].map((f) => evaluateLockedFrame(lock, f));
    const randSorted = [...rand].sort((a, b) => a.frame - b.frame);
    expect(randSorted).toEqual(seq);
  });

  it('samples mouth schedule, expression, captions, and camera zoom deterministically', () => {
    const lock = makeLockFixture();
    const f0 = evaluateLockedFrame(lock, 0);
    expect(f0.current.actors[0]?.mouth).toBe('rest');
    expect(f0.current.actors[0]?.expression).toBe('happy');
    expect(f0.current.caption).toBeNull();
    expect(f0.current.camera.zoom).toBeCloseTo(1, 3);
    expect(f0.nextSceneAssetRefs).toContain('starter.abstract-tech@1.0.0');

    const f15 = evaluateLockedFrame(lock, 15);
    expect(f15.current.actors[0]?.mouth).toBe('open');
    expect(f15.current.caption).toBe('First caption');

    const f30 = evaluateLockedFrame(lock, 30);
    expect(f30.current.actors[0]?.mouth).toBe('closed');
    expect(f30.current.caption).toBe('Second caption');

    const f44 = evaluateLockedFrame(lock, 44);
    expect(f44.current.camera.zoom).toBeCloseTo(1.1, 3);
  });

  it('evaluates crossfade transition with previous scene at boundary', () => {
    const lock = makeLockFixture();
    const mid = evaluateLockedFrame(lock, 52); // localFrame = 7 inside 15-frame crossfade
    expect(mid.current.sceneId).toBe('scene-2');
    expect(mid.transition.active).toBe(true);
    expect(mid.transition.kind).toBe('crossfade');
    expect(mid.previous?.sceneId).toBe('scene-1');
    expect(mid.transition.currentAlpha).toBeGreaterThan(0);
    expect(mid.transition.currentAlpha).toBeLessThan(1);

    const after = evaluateLockedFrame(lock, 65);
    expect(after.transition.active).toBe(false);
    expect(after.previous).toBeNull();
  });
});
