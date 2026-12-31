import { appendFileSync, cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPack } from '@video-ai-engine/asset-builder';
import { loadPacks } from '@video-ai-engine/catalog';
import { compileProjectLock } from '@video-ai-engine/compiler';
import { parseAndValidateProjectJson, type MouthState, type ProjectLock } from '@video-ai-engine/contracts';
import { evaluateLockedFrame } from '@video-ai-engine/renderer';
import { startPreviewServer } from '@video-ai-engine/renderer/preview/server.js';
import { loadAndVerifyLock, type LoadVerifiedLockResult } from './job-runner.js';
import { runLockCommand } from './lock.js';

describe('Issue 016: opt-in presenter pack (BR-M2-001–005, BR-M2-007)', () => {
  const repo = resolve(import.meta.dirname, '../../../..');
  const tmp = mkdtempSync(join(tmpdir(), 'presenter-test-'));
  const packs = ['starter', 'starter-v2'].map(name => join(tmp, name));
  const lockPath = join(tmp, 'dialogue.lock.json');
  const example = join(repo, 'docs/examples/presenters-v2.json');
  let assets: LoadVerifiedLockResult;

  beforeAll(async () => {
    for (const dir of packs) {
      cpSync(join(repo, 'packs', basename(dir)), dir, {
        recursive: true, filter: path => basename(path) !== 'dist',
      });
      buildPack(dir);
    }
    expect(await runLockCommand([
      example, ...packs.flatMap(p => ['--pack', p]), '--provider', 'mock',
      '--cache-dir', join(tmp, 'speech'), '--out', lockPath,
    ], false)).toBe(0);
    const verified = loadAndVerifyLock(lockPath, packs);
    if (!verified.ok) throw new Error(verified.message);
    assets = verified;
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('keeps exact legacy locks and static sprites with both packs installed', () => {
    const raw = readFileSync(example, 'utf8').replaceAll('@2.0.0', '@1.0.0');
    const { project } = parseAndValidateProjectJson(raw);
    if (!project) throw new Error('Invalid source fixture');
    const silent = { ...project, scenes: project.scenes.map(s => ({ ...s, speech: [] })) };
    const compile = (dirs: string[]) => {
      const result = loadPacks(dirs);
      if (!result.ok) throw new Error('Loading starter failed');
      return compileProjectLock(silent, result.registry);
    };
    const original = compile(packs.slice(0, 1));
    expect(compile(packs)).toEqual(original);
    expect(evaluateLockedFrame(original, 42, assets.skins)).toEqual(evaluateLockedFrame(original, 42));
    expect(loadAndVerifyLock(lockPath, packs.slice(0, 1))).toMatchObject({ ok: false });
  });

  it('previews the same poses as export across scrubs, transitions and chunk boundaries', async () => {
    const server = await startPreviewServer(assets);
    try {
      const frames = [0, 41, 42, 46, 59, 60, 119, 120, 179, 180, 239, 42];
      for (const frame of frames) {
        const url = new URL(server.url);
        url.pathname = '/api/frame';
        url.searchParams.set('f', String(frame));
        const result = await fetch(url);
        expect(result.status).toBe(200);
        const expected = evaluateLockedFrame(assets.lock, frame, assets.skins);
        expect(await result.json()).toEqual(JSON.parse(JSON.stringify(expected)));
        expect(expected.current.assetRefs).toHaveLength(5);
        for (const actor of expected.current.actors) {
          const names = actor.parts?.map(p => p.attachment);
          expect(names).toHaveLength(19);
          expect(names).toEqual(expect.arrayContaining(['body', 'waist', 'neck', 'head', 'mouth-' + actor.mouth]));
          for (const limb of ['arm-upper', 'arm-lower', 'thigh', 'shin', 'foot']) {
            expect(names?.filter(name => name === limb)).toHaveLength(2);
          }
        }
      }
    } finally {
      await server.close();
    }
  });

  it('draws all eight mouths for each actor and restores the expression at audio end', () => {
    const mouths: MouthState[] = ['rest', 'open', 'wide', 'narrow', 'rounded', 'tongue', 'teeth', 'closed'];
    const schedule = mouths.map((mouth, frame) => ({ frame, mouth }));
    for (const [index, speech] of assets.lock.speech.entries()) {
      const lock: ProjectLock = {
        ...assets.lock,
        speech: [{ ...speech, startFrame: 0, sampleCount: 8 * 1600 }],
        scenes: assets.lock.scenes.map(scene => ({
          ...scene, actors: scene.actors.map(a => ({ ...a, mouthSchedule: schedule })),
        })),
      };
      const actors = (frame: number) => evaluateLockedFrame(lock, frame, assets.skins).current.actors;
      for (const [f, mouth] of mouths.entries()) {
        expect(actors(f)[index]?.parts?.map(p => p.attachment)).toContain('mouth-' + mouth);
        expect(actors(f)[1 - index]?.mouth).toBe('wide');
      }
      expect(actors(8)[index]?.mouth).toBe('wide');
      const muted = { ...lock, speech: lock.speech.map(sp => ({ ...sp, lipSync: false })) };
      expect(evaluateLockedFrame(muted, 1, assets.skins).current.actors[index]?.mouth).toBe('wide');
    }
  });

  it('preserves both identities through blinks and all four expressions', () => {
    const expressions = ['neutral', 'happy', 'concerned', 'surprised'] as const;
    const lock: ProjectLock = {
      ...assets.lock, speech: [],
      scenes: assets.lock.scenes.map(scene => ({
        ...scene, actors: scene.actors.map(a => ({
          ...a, expressions: expressions.map((expression, i) => ({
            expression, startFrame: i * 60, durationFrames: 60,
          })),
        })),
      })),
    };
    const samples = Array.from({ length: 240 }, (_, f) => evaluateLockedFrame(lock, f, assets.skins).current);
    for (const i of [0, 1]) {
      const actors = samples.map(s => s.actors[i]);
      expect(actors.some(a => a?.blinking)).toBe(true);
      for (const expression of expressions) {
        const actor = actors.find(a => a?.expression === expression && !a.blinking);
        expect(actor?.parts?.map(p => p.attachment)).toEqual(expect.arrayContaining([
          'head', 'brows-' + expression, expression === 'neutral' ? 'eyes-open' : 'eyes-' + expression,
        ]));
      }
      for (const a of actors.filter(a => a?.blinking)) {
        expect(a?.parts?.map(p => p.attachment)).toContain('eyes-blink');
      }
    }
  });

  it('refuses to start a preview with incomplete cutout resources', async () => {
    await expect(startPreviewServer({ ...assets, skins: {} })).rejects.toThrow(/Incomplete cutout/);
    await expect(startPreviewServer({ ...assets, assetFiles: {} })).rejects.toThrow(/Incomplete cutout/);
  });

  it('rejects altered and missing detail sheets even when the primary file still matches', () => {
    const file = assets.assetFiles['starter.presenter-b@2.0.0#1'];
    if (!file) throw new Error('Missing texture');
    const original = readFileSync(file);
    renameSync(file, file + '.bak');
    try {
      expect(loadAndVerifyLock(lockPath, packs)).toMatchObject({ ok: false, code: 'INTEGRITY_FAILED' });
      writeFileSync(file, original);
      appendFileSync(file, 'changed');
      expect(loadAndVerifyLock(lockPath, packs)).toMatchObject({ ok: false, code: 'INTEGRITY_FAILED' });
    } finally {
      renameSync(file + '.bak', file);
    }
  });

  it('rejects incompatible skeletons, missing frames and invalid crops before swapping the build', () => {
    const dir = join(tmp, 'starter-v2');
    const file = join(dir, 'source/a/skin.json');
    const raw = readFileSync(file, 'utf8');
    const skin = JSON.parse(raw);
    try {
      for (const bad of [
        { ...skin, skeleton: 'starter.humanoid@2.0.0' },
        { ...skin, frames: { ...skin.frames, wave: undefined } },
        { ...skin, frames: { ...skin.frames, head: [0, 4095, 0, 40, 40, 0, 0, 40, 40] } },
      ]) {
        writeFileSync(file, JSON.stringify(bad));
        expect(() => buildPack(dir)).toThrow(/Invalid cutout/);
        expect(loadAndVerifyLock(lockPath, packs).ok).toBe(true);
      }
    } finally {
      writeFileSync(file, raw);
    }
  });
});
