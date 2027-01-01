import { describe, expect, it } from 'vitest';
import type { ProjectLock } from '@video-ai-engine/contracts';
import { evaluateLockedFrame, traceTime } from './locked-evaluator.js';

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

describe('chart motion in preview and export', () => {
  function chart(parts: ProjectLock['scenes'][number]['primitives'], durationFrames = 100) {
    const lock = makeLockFixture();
    const scene = lock.scenes[0]!;
    const primitives = [{ id: 'axis:x', kind: 'line', z: 30, y1: 100 }, ...parts]
      .map(p => ({ ...p, id: scene.id + ':' + p.id }));
    const plan: ProjectLock = {
      ...lock, totalFrames: durationFrames,
      scenes: [{ ...scene, template: 'chart', durationFrames, primitives }],
    };
    return (frame: number, key: string) => evaluateLockedFrame(plan, frame).current.primitives
      .find(p => p.id === scene.id + ':' + key);
  }

  it('staggered bars grow from zero and signed counters follow their tips', () => {
    const at = chart([
      { id: 'bar:0', kind: 'rect', z: 40, y: 20, height: 80 },
      { id: 'bar:1', kind: 'rect', z: 40, y: 100, height: 40 },
      { id: 'bar:1:value', kind: 'text', z: 212, y: 148, text: '-4.5' },
    ]);
    expect(at(4, 'axis:x')?.chartAlpha).toBeGreaterThan(0);
    expect(at(9, 'bar:0')).toMatchObject({ y: 100, height: 0 });
    const mid = at(22, 'bar:0');
    expect(Number(mid?.height)).toBeGreaterThan(0);
    expect(Number(mid?.y) + Number(mid?.height)).toBeCloseTo(100);
    expect(at(22, 'bar:1')?.height).toBe(0);
    expect(at(46, 'bar:1')?.y).toBe(100);
    expect(Number(at(46, 'bar:1:value')?.text)).toBeLessThan(0);
    expect(Number(at(46, 'bar:1:value')?.text)).toBeGreaterThan(-4.5);
    expect(at(60, 'bar:1:value')).toMatchObject({ text: '-4.5', y: 148 });
    expect(at(99, 'bar:1')).toEqual(at(60, 'bar:1'));
    expect(at(22, 'bar:0')).toEqual(mid);
  });

  it('draws the segment before revealing its endpoint and label', () => {
    const at = chart([
      { id: 'point:0', kind: 'circle', z: 41, radius: 10 },
      { id: 'line:0', kind: 'line', z: 40, x1: 0, y1: 100, x2: 100, y2: 0 },
      { id: 'point:1', kind: 'circle', z: 41, radius: 10 },
      { id: 'point:1:label', kind: 'text', z: 211, text: 'B' },
    ]);
    expect(Number(at(30, 'line:0')?.x2)).toBeGreaterThan(0);
    expect(Number(at(30, 'line:0')?.y2)).toBeGreaterThan(0);
    expect(at(30, 'point:1')?.radius).toBe(0);
    expect(at(56, 'line:0')?.x2).toBe(100);
    expect(Number(at(56, 'point:1:label')?.chartAlpha)).toBeGreaterThan(0);
    expect(at(60, 'point:1')?.radius).toBe(10);
  });

  it('finishes a single point in short and single-frame scenes', () => {
    const point = [{ id: 'point:0', kind: 'circle', z: 41, radius: 10 }];
    expect(chart(point, 11)(7, 'point:0')?.radius).toBe(10);
    expect(chart(point, 1)(0, 'point:0')?.radius).toBe(10);
  });
});

it('maps narration starts to trace phases independently of playback order',()=>{
  const times = [6,48,105,151,197];
  expect(times.map(f=>traceTime(f,246,times))).toEqual([0.055,0.16,0.4,0.7,0.79]);
  expect(traceTime(245,246,times)).toBe(1);
  expect(traceTime(50,101,[])).toBe(0.5);
});

it('matches both morph layers in screen space under different cameras',()=>{
  const lock = makeLockFixture();
  const scenes = lock.scenes.map((s,i)=>({...s,props:[{id:'morph-moon',asset:'test.moon@1.0.0',
    position:[i?1400:500,500] as const,scale:i?1:2,z:1,bounds:{width:176,height:176},anchor:{x:0.5,y:0.5}}]}));
  const frame = evaluateLockedFrame({...lock,scenes},52);
  const points = [frame.previous!,frame.current].map(s=>{
    const p = s.primitives.find(p=>p.kind==='prop')!;
    return [(Number(p.x)-s.camera.centerX)*s.camera.zoom,Number(p.width)*s.camera.zoom];
  });
  expect(points[0]![0]).toBeCloseTo(points[1]![0]!);
  expect(points[0]![1]).toBeCloseTo(points[1]![1]!);
  expect(points[0]![0]).toBeGreaterThan(-400);
  expect(points[0]![0]).toBeLessThan(400);
});
