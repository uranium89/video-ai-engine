import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Deterministic generator for the 50-scene, 15-minute (27,000 frames @ 30fps)
 * synthetic stress fixture (docs/PRD.md NFR-04, NFR-07; ROADMAP Issue 029).
 */
const OUT_PATH = resolve(import.meta.dirname, '../docs/examples/fixture-15min.json');

const BACKGROUNDS = [
  'starter.abstract-tech@1.0.0',
  'starter.studio@1.0.0',
  'starter.office@1.0.0',
  'starter.finance-grid@1.0.0',
  'starter.classroom@1.0.0',
  'starter.city@1.0.0',
];

const CAMERAS = [
  'starter.camera-static@1.0.0',
  'starter.camera-slow-push@1.0.0',
  'starter.camera-pull-back@1.0.0',
  'starter.camera-pan-left@1.0.0',
  'starter.camera-pan-right@1.0.0',
  'starter.camera-follow-target@1.0.0',
];

const TRANSITIONS = ['cut', 'fade', 'crossfade', 'slide-left', 'slide-right', 'wipe'];
const MOTIONS = ['starter.idle@1.0.0', 'starter.talk@1.0.0', 'starter.nod@1.0.0', 'starter.wave@1.0.0'];
const TEMPLATES = ['title', 'presenter', 'dialogue', 'chart', 'comparison', 'diagram'];

// 50 scenes × 540 frames = 27,000 frames = 900s = 15 minutes at 30fps.
const SCENE_COUNT = 50;
const SCENE_FRAMES = 540;

const scenes = [];
for (let i = 0; i < SCENE_COUNT; i++) {
  const template = TEMPLATES[i % TEMPLATES.length];
  const bg = BACKGROUNDS[i % BACKGROUNDS.length];
  const cam = CAMERAS[i % CAMERAS.length];
  const transitionKind = i === 0 ? 'cut' : TRANSITIONS[i % TRANSITIONS.length];
  const transitionDuration = transitionKind === 'cut' ? 0 : 15;
  const num = String(i + 1).padStart(2, '0');

  const actors = [];
  const motions = [];
  const expressions = [];
  let content;

  if (template === 'presenter') {
    actors.push({
      id: 'host',
      asset: i % 2 === 0 ? 'starter.presenter-a@1.0.0' : 'starter.presenter-b@1.0.0',
      position: [440, 980],
      scale: 0.8,
      z: 1,
    });
    motions.push({
      actor: 'host',
      preset: MOTIONS[i % MOTIONS.length],
      startFrame: 0,
      durationFrames: SCENE_FRAMES,
    });
    expressions.push({
      actor: 'host',
      expression: i % 2 === 0 ? 'happy' : 'neutral',
      startFrame: 0,
      durationFrames: SCENE_FRAMES,
    });
    content = {
      kind: 'presenter',
      heading: `Scene ${num}: Presenter`,
      body: 'Synthetic 15-minute stress benchmark scene.',
    };
  } else if (template === 'dialogue') {
    actors.push(
      {
        id: 'alice',
        asset: 'starter.presenter-a@1.0.0',
        position: [420, 980],
        scale: 0.78,
        z: 1,
      },
      {
        id: 'bob',
        asset: 'starter.presenter-b@1.0.0',
        position: [1500, 980],
        scale: 0.78,
        z: 1,
      },
    );
    motions.push(
      { actor: 'alice', preset: 'starter.talk@1.0.0', startFrame: 0, durationFrames: 270 },
      { actor: 'bob', preset: 'starter.nod@1.0.0', startFrame: 270, durationFrames: 270 },
    );
    expressions.push(
      { actor: 'alice', expression: 'neutral', startFrame: 0, durationFrames: SCENE_FRAMES },
      { actor: 'bob', expression: 'happy', startFrame: 0, durationFrames: SCENE_FRAMES },
    );
    content = { kind: 'dialogue', heading: `Scene ${num}: Dialogue` };
  } else if (template === 'chart') {
    content = {
      kind: 'chart',
      heading: `Scene ${num}: Throughput`,
      yLabel: 'Frames',
      unit: 'k',
      chartType: 'bar',
      series: [
        { label: 'Q1', value: 10 + (i % 15) },
        { label: 'Q2', value: 18 + (i % 10) },
        { label: 'Q3', value: 22 + (i % 12) },
        { label: 'Q4', value: 29 + (i % 8) },
      ],
    };
  } else if (template === 'comparison') {
    content = {
      kind: 'comparison',
      heading: `Scene ${num}: Comparison`,
      items: [
        { label: 'Baseline', value: 50, unit: '%' },
        { label: 'Target', value: 95, unit: '%' },
      ],
    };
  } else if (template === 'diagram') {
    content = {
      kind: 'diagram',
      heading: `Scene ${num}: Pipeline`,
      nodes: [
        { id: 'in', label: 'Lock' },
        { id: 'mid', label: 'Chunks' },
        { id: 'out', label: 'MP4' },
      ],
      edges: [
        { from: 'in', to: 'mid', label: 'render' },
        { from: 'mid', to: 'out', label: 'encode' },
      ],
    };
  } else {
    content = {
      kind: 'title',
      heading: `Chapter ${num}`,
      body: '15-minute synthetic stress fixture (27,000 frames @ 30fps)',
    };
  }

  scenes.push({
    id: `s${num}-${template}`,
    durationFrames: SCENE_FRAMES,
    template,
    background: bg,
    actors,
    motions,
    expressions,
    speech: [],
    camera: {
      preset: cam,
      startFrame: 0,
      durationFrames: SCENE_FRAMES,
      from: { center: [960, 540], zoom: 1 },
      to: { center: [960, 540], zoom: template === 'title' ? 1.05 : 1 },
    },
    transition: { kind: transitionKind, durationFrames: transitionDuration },
    content,
  });
}

const project = {
  schemaVersion: 1,
  id: 'm5-fixture-15min',
  profile: { width: 1920, height: 1080, fps: 30 },
  seed: 2026,
  scenes,
};

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
console.log(`Generated ${OUT_PATH}: ${scenes.length} scenes, ${scenes.length * SCENE_FRAMES} frames.`);
