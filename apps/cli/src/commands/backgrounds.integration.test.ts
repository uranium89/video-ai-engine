import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPack, parseAndValidatePngHeader } from '@video-ai-engine/asset-builder';
import { loadPacks } from '@video-ai-engine/catalog';
import { compileProjectLock, validateProjectSemantics } from '@video-ai-engine/compiler';
import { parseAndValidateProjectJson } from '@video-ai-engine/contracts';
import { evaluateLockedFrame } from '@video-ai-engine/renderer';
import { loadAndVerifyLock } from './job-runner.js';
import { runLockCommand } from './lock.js';

const approved = new Map([
  ['starter.abstract-tech@2.0.0', 'abstract-tech.png'],
  ['starter.studio@2.0.0', 'studio.png'],
  ['starter.office@2.0.0', 'office.png'],
  ['starter.classroom@2.0.0', 'classroom-tall.png'],
  ['starter.city@2.0.0', 'city-night.png'],
  ['starter.finance-grid@2.0.0', 'finance-grid.png'],
]);

describe('Issue 030: opt-in starter backgrounds and props (BR-M2-004, BR-M2-007)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const tmp = mkdtempSync(join(tmpdir(), 'starter-backgrounds-'));
  const packs = ['starter', 'starter-v2'].map(name => join(tmp, name));
  const example = join(root, 'docs/examples/backgrounds-v2.json');

  beforeAll(() => {
    for (const dir of packs) {
      cpSync(join(root, 'packs', basename(dir)), dir, {
        recursive: true, filter: path => basename(path) !== 'dist',
      });
      buildPack(dir);
    }
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  function registry(dirs: string[]) {
    const loaded = loadPacks(dirs);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    return loaded.registry;
  }

  it('adds twenty distinct RGBA props alongside the unchanged original catalog', () => {
    const original = registry(packs.slice(0, 1));
    const both = registry(packs);
    const props = original.list({ kind: 'prop' });
    expect(props).toHaveLength(20);
    expect(both.list({ kind: 'prop' })).toHaveLength(40);
    const hashes = new Set<string>();
    for (const old of props) {
      const ref = old.asset.id + '@2.0.0';
      expect(original.resolve(ref)).toBeUndefined();
      expect(both.resolve(old.ref)).toEqual(old);
      const entry = both.resolve(ref);
      if (!entry?.distFilePath || !entry.asset.thumbnail || !entry.sha256) throw new Error(ref);
      const { kind, tags, bounds, anchor, styleFamily } = old.asset;
      expect(entry.asset).toMatchObject({ kind, tags, bounds, anchor, styleFamily });
      expect(entry.sha256).not.toBe(old.sha256);
      hashes.add(entry.sha256);
      for (const [path, size] of [
        [entry.distFilePath, 400], [join(entry.packRoot, entry.asset.thumbnail), 160],
      ] as const) {
        expect(parseAndValidatePngHeader(readFileSync(path), ref)).toMatchObject({
          width: size, height: size, bitDepth: 8, colorType: 6,
        });
      }
    }
    expect(hashes.size).toBe(20);
  });

  it('locks all six approved PNGs and resolves their thumbnails and frame textures', async () => {
    const lockPath = join(tmp, 'scenes.lock.json');
    expect(await runLockCommand([
      example, ...packs.flatMap(p => ['--pack', p]), '--out', lockPath,
      '--provider', 'mock', '--cache-dir', join(tmp, 'speech'),
    ], false)).toBe(0);
    const result = loadAndVerifyLock(lockPath, packs);
    if (!result.ok) throw new Error(result.message);
    const catalog = registry(packs);
    expect(result.lock.scenes.map(s => s.backgroundRef).sort()).toEqual([...approved.keys()].sort());
    for (const scene of result.lock.scenes) {
      const ref = scene.backgroundRef;
      const entry = catalog.resolve(ref);
      const filename = approved.get(ref);
      const built = result.assetFiles[ref];
      if (!filename || !built || !entry?.asset.thumbnail) throw new Error('Missing art for ' + ref);
      const original = readFileSync(join(root, 'docs/concepts/starter-backgrounds', filename));
      expect(readFileSync(built).equals(original)).toBe(true);
      const thumb = readFileSync(join(entry.packRoot, entry.asset.thumbnail));
      expect(parseAndValidatePngHeader(thumb, ref)).toMatchObject({ width: 320, height: 180 });
      const state = evaluateLockedFrame(result.lock, scene.globalStartFrame, result.skins);
      expect(state.current.assetRefs).toContain(ref);
      expect(state.current.primitives).toContainEqual(expect.objectContaining({ kind: 'background', assetRef: ref }));
    }
  });

  it('preserves the original six backgrounds and rejects a missing version without substitution', () => {
    const { project } = parseAndValidateProjectJson(readFileSync(example, 'utf8'));
    if (!project) throw new Error('Invalid example');
    const original = registry(packs.slice(0, 1));
    const both = registry(packs);
    const legacy = {
      ...project,
      scenes: project.scenes.map(scene => ({
        ...scene, background: scene.background.replace('@2.0.0', '@1.0.0'),
        actors: scene.actors.map(a => ({ ...a, asset: a.asset.replace('@2.0.0', '@1.0.0') })),
      })),
    };
    expect(compileProjectLock(legacy, both)).toEqual(compileProjectLock(legacy, original));
    const missing = { ...legacy, scenes: legacy.scenes.map(s => ({ ...s, background: 'starter.city@2.0.0' })) };
    expect(validateProjectSemantics(missing, original).errors).toContainEqual(
      expect.objectContaining({ code: 'UNKNOWN_ASSET', path: '/scenes/0/background' }),
    );
  });
});
