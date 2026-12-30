import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseAndValidateRef } from './test-helper.js';
import { parseAssetRef } from './manifest.js';
import { loadPacks } from './registry.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'video-ai-catalog-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function writeMinimalPack(
  dir: string,
  overrides: {
    id?: string;
    version?: string;
    dependencies?: Array<{ id: string; version: string }>;
    commercialVideo?: boolean;
    sourcePath?: string;
    distHash?: string;
    assetId?: string;
  } = {},
): void {
  const id = overrides.id ?? 'testpack';
  const version = overrides.version ?? '1.0.0';
  const assetId = overrides.assetId ?? `${id}.bg`;
  const sourcePath = overrides.sourcePath ?? 'source/bg.txt';
  mkdirSync(join(dir, 'source'), { recursive: true });
  mkdirSync(join(dir, 'rights'), { recursive: true });
  writeFileSync(join(dir, 'rights/approval.txt'), 'original test approval');
  const content = Buffer.from('original-bg-bytes', 'utf8');
  if (sourcePath === 'source/bg.txt') {
    writeFileSync(join(dir, sourcePath), content);
  }

  const manifest = {
    schemaVersion: 1,
    id,
    version,
    dependencies: overrides.dependencies ?? [],
    assets: [
      {
        id: assetId,
        version: '1.0.0',
        kind: 'background',
        tags: ['studio', 'dark'],
        styleFamily: 'editorial-flat',
        source: [sourcePath],
        rightsId: 'orig',
      },
    ],
    rights: [
      {
        id: 'orig',
        origin: 'original',
        creator: 'Test Studio',
        license: 'LicenseRef-Test',
        proof: 'rights/approval.txt',
        commercialVideo: overrides.commercialVideo ?? true,
        redistributeSource: false,
        redistributeRuntime: false,
        attribution: '',
      },
    ],
  };
  writeFileSync(join(dir, 'pack.json'), JSON.stringify(manifest, null, 2));

  if (overrides.distHash !== undefined) {
    mkdirSync(join(dir, 'dist/assets'), { recursive: true });
    writeFileSync(join(dir, 'dist/assets/bg.bin'), content);
    const dist = {
      schemaVersion: 1,
      packId: id,
      packVersion: version,
      files: {
        [`${assetId}@1.0.0`]: {
          path: 'dist/assets/bg.bin',
          sha256: overrides.distHash,
          bytes: content.byteLength,
        },
      },
    };
    writeFileSync(join(dir, 'dist/catalog.json'), JSON.stringify(dist, null, 2));
  }
}

describe('BR-M1-003: catalog registry, manifest, integrity, and rights', () => {
  it('parses only exact SemVer asset refs and rejects ranges', () => {
    expect(parseAssetRef('starter.presenter-a@1.0.0')).toEqual({
      id: 'starter.presenter-a',
      version: '1.0.0',
      ref: 'starter.presenter-a@1.0.0',
    });
    expect(parseAssetRef('starter.presenter-a@^1.0.0')).toBeNull();
    expect(parseAssetRef('starter.presenter-a')).toBeNull();
    expect(parseAndValidateRef('starter.studio@1.0.0')).toBe(true);
  });

  it('loads valid pack, verifies SHA-256, and queries deterministically', () => {
    const dir = makeTempDir();
    const goodHash = createHash('sha256').update(Buffer.from('original-bg-bytes', 'utf8')).digest('hex');
    writeMinimalPack(dir, { distHash: goodHash });

    const res = loadPacks([dir]);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.registry.resolve('testpack.bg@1.0.0')?.sha256).toBe(goodHash);
    expect(res.registry.resolve('testpack.missing@1.0.0')).toBeUndefined();
    expect(res.registry.list({ kind: 'background', tag: 'studio' })).toHaveLength(1);
    expect(res.registry.list({ kind: 'character' })).toHaveLength(0);
  });

  it('rejects duplicate asset refs across packs', () => {
    const dirA = makeTempDir();
    const dirB = makeTempDir();
    writeMinimalPack(dirA, { id: 'pack-a', assetId: 'shared.bg' });
    writeMinimalPack(dirB, { id: 'pack-b', assetId: 'shared.bg' });

    const res = loadPacks([dirA, dirB]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'DUPLICATE_ID')).toBe(true);
  });

  it('rejects assets without commercialVideo rights', () => {
    const dir = makeTempDir();
    writeMinimalPack(dir, { commercialVideo: false });

    const res = loadPacks([dir], { requireCommercialVideo: true });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'RIGHTS_DENIED')).toBe(true);
  });

  it('detects dist asset SHA-256 corruption', () => {
    const dir = makeTempDir();
    writeMinimalPack(dir, { distHash: '0'.repeat(64) });

    const res = loadPacks([dir], { verifyDistHashes: true });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'INTEGRITY_FAILED')).toBe(true);
  });

  it('denies path traversal in manifest source paths', () => {
    const dir = makeTempDir();
    writeMinimalPack(dir, { sourcePath: '../../etc/passwd' });

    const res = loadPacks([dir]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'INTEGRITY_FAILED')).toBe(true);
  });

  it('denies symlinks inside pack directory', () => {
    const dir = makeTempDir();
    const outside = makeTempDir();
    writeFileSync(join(outside, 'secret.txt'), 'nope');
    writeMinimalPack(dir);
    rmSync(join(dir, 'source/bg.txt'));
    symlinkSync(join(outside, 'secret.txt'), join(dir, 'source/bg.txt'));

    const res = loadPacks([dir]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'INTEGRITY_FAILED')).toBe(true);
  });

  it('detects circular pack dependencies', () => {
    const dirA = makeTempDir();
    const dirB = makeTempDir();
    writeMinimalPack(dirA, {
      id: 'alpha',
      assetId: 'alpha.bg',
      dependencies: [{ id: 'beta', version: '1.0.0' }],
    });
    writeMinimalPack(dirB, {
      id: 'beta',
      assetId: 'beta.bg',
      dependencies: [{ id: 'alpha', version: '1.0.0' }],
    });

    const res = loadPacks([dirA, dirB]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'INTEGRITY_FAILED')).toBe(true);
  });
});
