import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAndValidateProjectJson, type ProjectSource } from '@video-ai-engine/contracts';
import { loadPacks } from '@video-ai-engine/catalog';
import { compileProvisionalSlice } from './provisional.js';
import { validateProjectSemantics } from './semantic.js';

const repoRoot = resolve(import.meta.dirname, '../../..');
const packDir = resolve(repoRoot, 'packs/seed-m1');
const exampleRaw = readFileSync(resolve(repoRoot, 'docs/examples/project.json'), 'utf8');

function loadFixture(): ProjectSource {
  const { project, report } = parseAndValidateProjectJson(exampleRaw);
  expect(report.valid).toBe(true);
  if (!project) throw new Error('Expected valid fixture');
  return JSON.parse(JSON.stringify(project)) as ProjectSource;
}

describe('BR-M1-004: semantic validator with interval sweep', () => {
  it('validates docs/examples/project.json against packs/seed-m1', () => {
    const loaded = loadPacks([packDir]);
    expect(loaded.ok).toBe(true);

    const project = loadFixture();
    const report = validateProjectSemantics(project, loaded.registry);
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('compiles provisional vertical slice deterministically to 300 frames', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const a = compileProvisionalSlice(project, loaded.registry);
    const b = compileProvisionalSlice(project, loaded.registry);
    expect(a.provisional).toBe(true);
    expect(a.totalFrames).toBe(300);
    expect(a.scenes).toHaveLength(2);
    expect(a.contentHash).toBe(b.contentHash);
  });

  it('detects duplicate scene IDs', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const mutated: ProjectSource = {
      ...project,
      scenes: [project.scenes[0]!, { ...project.scenes[1]!, id: 'intro' }],
    };
    const report = validateProjectSemantics(mutated, loaded.registry);
    expect(report.errors.some((e) => e.code === 'DUPLICATE_ID')).toBe(true);
  });

  it('detects unknown assets and unknown targets', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const s0 = project.scenes[0]!;
    const mutated: ProjectSource = {
      ...project,
      scenes: [
        {
          ...s0,
          background: 'starter.missing@1.0.0',
          motions: [{ ...s0.motions[0]!, actor: 'ghost' }],
        },
        project.scenes[1]!,
      ],
    };
    const report = validateProjectSemantics(mutated, loaded.registry);
    expect(report.errors.some((e) => e.code === 'UNKNOWN_ASSET')).toBe(true);
    expect(report.errors.some((e) => e.code === 'UNKNOWN_TARGET')).toBe(true);
  });

  it('detects overlapping motion intervals and allows adjacent half-open ranges', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const s0 = project.scenes[0]!;

    const adjacent: ProjectSource = {
      ...project,
      scenes: [
        {
          ...s0,
          motions: [
            { ...s0.motions[0]!, startFrame: 0, durationFrames: 60 },
            { ...s0.motions[0]!, startFrame: 60, durationFrames: 60 },
          ],
        },
        project.scenes[1]!,
      ],
    };
    expect(validateProjectSemantics(adjacent, loaded.registry).valid).toBe(true);

    const overlap: ProjectSource = {
      ...project,
      scenes: [
        {
          ...s0,
          motions: [
            { ...s0.motions[0]!, startFrame: 0, durationFrames: 61 },
            { ...s0.motions[0]!, startFrame: 60, durationFrames: 60 },
          ],
        },
        project.scenes[1]!,
      ],
    };
    expect(
      validateProjectSemantics(overlap, loaded.registry).errors.some(
        (e) => e.code === 'TRACK_OVERLAP',
      ),
    ).toBe(true);
  });

  it('detects invalid first-scene transition and out-of-range intervals', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const s0 = project.scenes[0]!;
    const mutated: ProjectSource = {
      ...project,
      scenes: [
        {
          ...s0,
          transition: { kind: 'crossfade', durationFrames: 10 },
          expressions: [{ ...s0.expressions[0]!, startFrame: 150, durationFrames: 60 }],
        },
        project.scenes[1]!,
      ],
    };
    const report = validateProjectSemantics(mutated, loaded.registry);
    expect(report.errors.filter((e) => e.code === 'RANGE_INVALID').length).toBeGreaterThanOrEqual(2);
  });

  it('detects SPEECH_OVERRUN, VISEME_MISSING, VOICE_UNSUPPORTED, and RESOURCE_LIMIT', () => {
    const loaded = loadPacks([packDir]);
    const project = loadFixture();
    const report = validateProjectSemantics(project, loaded.registry, {
      allowedVoices: ['en-US-OtherVoice'],
      maxNodes: 2,
      preparedSpeech: {
        'intro:0': {
          pcmHash: 'a'.repeat(64),
          sampleRate: 48000,
          channels: 1,
          sampleCount: 999_999,
          words: [],
          visemes: [],
        },
      },
    });
    const codes = new Set(report.errors.map((e) => e.code));
    expect(codes.has('VOICE_UNSUPPORTED')).toBe(true);
    expect(codes.has('SPEECH_OVERRUN')).toBe(true);
    expect(codes.has('VISEME_MISSING')).toBe(true);
    expect(codes.has('RESOURCE_LIMIT')).toBe(true);
  });
});

it('accepts off-screen narration only without lip sync',()=>{
  const project = loadFixture();
  const scene = project.scenes[0]!;
  const {registry} = loadPacks([packDir]);
  const check = (lipSync:boolean)=>validateProjectSemantics({...project,scenes:[{
    ...scene,speech:[{...scene.speech[0]!,actor:'narrator',lipSync}],
  }]},registry);
  expect(check(false).valid).toBe(true);
  expect(check(true).errors.some(e=>e.code==='UNKNOWN_TARGET')).toBe(true);
});
