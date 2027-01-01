import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPacks } from '@video-ai-engine/catalog';
import { validateProjectSchema, type ProjectSource } from '@video-ai-engine/contracts';
import { planAudio } from './audio.js';
import { validateProjectSemantics } from './semantic.js';

const project: ProjectSource = JSON.parse(readFileSync('docs/examples/project.json', 'utf8'));
const intro = project.scenes[0]!;
describe('BR-AUD-01 audio planning', () => {
  it('keeps old projects silent and places Vietnamese cues at speech onset', () => {
    expect(planAudio(project)).toEqual([]);
    const speech = [{ ...intro.speech[0]!, text: 'Cảnh báo nguy hiểm, lỗi!' }];
    const source = { ...project, autoAudio: true, scenes: [{ ...intro, speech }] };
    expect(planAudio(source)).toMatchObject([
      { asset: 'audio.suspense@1.0.0', durationFrames: 180 },
      { asset: 'audio.error@1.0.0', startFrame: 10 },
    ]);
  });
  it('resumes project music at the global offset and respects empty overrides', () => {
    const scene = { ...intro, sfx: [] };
    const music = { asset: 'audio.ambient@1.0.0' };
    expect(planAudio({ ...project, autoAudio: true, scenes: [scene, { ...scene, music }, scene] }))
      .toMatchObject([{ offsetFrames: 0 }, { ...music, offsetFrames: 0 }, { offsetFrames: 360 }]);
  });
  it('rejects unsafe refs, invalid gain, wrong kinds and cues at the exclusive end', () => {
    expect(validateProjectSchema({ ...project, music: { asset: '/tmp/a.wav' } }).valid).toBe(false);
    expect(validateProjectSchema({ ...project, music: { asset: intro.background, volume: 2 } }).valid).toBe(false);
    const packs = loadPacks(['packs/seed-m1']);
    if (!packs.ok) throw new Error('Missing seed pack');
    const sfx = [{ asset: intro.background, startFrame: intro.durationFrames }];
    const result = validateProjectSemantics({ ...project, scenes: [{ ...intro, sfx }] }, packs.registry);
    expect(result.errors.map(e => e.code)).toEqual(expect.arrayContaining(['RANGE_INVALID', 'UNKNOWN_ASSET']));
  });
});
