import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AssetBuildError,
  buildPack,
  DeterministicShelfPacker,
  parseAndValidatePngHeader,
} from './index.js';

function makeMinimalPng(width: number, height: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(6, 9);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(13, 0);
  const type = Buffer.from('IHDR', 'ascii');
  const crc = Buffer.alloc(4);
  return Buffer.concat([sig, len, type, ihdr, crc]);
}

const tempDirs: string[] = [];

function createTempPack(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vae-pack-test-'));
  tempDirs.push(dir);
  mkdirSync(join(dir, 'rights'), { recursive: true });
  mkdirSync(join(dir, 'source', 'backgrounds'), { recursive: true });
  mkdirSync(join(dir, 'source', 'characters'), { recursive: true });
  writeFileSync(join(dir, 'rights', 'approval.txt'), 'Owner approved test asset.');
  writeFileSync(join(dir, 'source', 'backgrounds', 'bg.png'), makeMinimalPng(64, 36));
  writeFileSync(join(dir, 'source', 'characters', 'char.png'), makeMinimalPng(32, 48));
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({
      schemaVersion: 1,
      id: 'testpack',
      version: '1.0.0',
      dependencies: [],
      assets: [
        {
          id: 'testpack.bg',
          version: '1.0.0',
          kind: 'background',
          tags: ['bg'],
          styleFamily: 'flat',
          source: ['source/backgrounds/bg.png'],
          rightsId: 'own',
        },
        {
          id: 'testpack.char',
          version: '1.0.0',
          kind: 'character',
          tags: ['presenter'],
          styleFamily: 'flat',
          source: ['source/characters/char.png'],
          rightsId: 'own',
        },
      ],
      rights: [
        {
          id: 'own',
          origin: 'original',
          creator: 'Test',
          license: 'LicenseRef-Test',
          proof: 'rights/approval.txt',
          commercialVideo: true,
          redistributeSource: true,
          redistributeRuntime: true,
          attribution: '',
        },
      ],
    }),
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d !== undefined) rmSync(d, { recursive: true, force: true });
  }
});

describe('BR-M2-004: asset builder security, determinism, and atlas packing', () => {
  it('builds deterministic identical catalog hashes on repeat runs', () => {
    const packDir = createTempPack();
    const first = buildPack(packDir);
    const second = buildPack(packDir);
    expect(first.catalogHash).toBe(second.catalogHash);
    expect(first.files).toEqual(second.files);
    expect(first.atlasLayout?.frames.length).toBe(1);
    expect(first.atlasLayout?.frames[0]?.rotated).toBe(false);
    expect(first.atlasLayout?.frames[0]?.trimmed).toBe(false);
  });

  it('rejects oversized PNG headers (>4096) and corrupt signatures', () => {
    expect(() => parseAndValidatePngHeader(makeMinimalPng(5000, 100), 'huge.png')).toThrow(
      AssetBuildError,
    );
    expect(() => parseAndValidatePngHeader(Buffer.from('not-a-png'), 'bad.png')).toThrow(
      AssetBuildError,
    );
  });

  it('rejects symlinks inside packs', () => {
    const packDir = createTempPack();
    const linkTarget = join(packDir, 'rights', 'approval.txt');
    const badPath = join(packDir, 'source', 'backgrounds', 'link.png');
    symlinkSync(linkTarget, badPath);
    const raw = JSON.parse(
      JSON.stringify({
        schemaVersion: 1,
        id: 'testpack',
        version: '1.0.0',
        dependencies: [],
        assets: [
          {
            id: 'testpack.bad',
            version: '1.0.0',
            kind: 'background',
            tags: ['bad'],
            styleFamily: 'flat',
            source: ['source/backgrounds/link.png'],
            rightsId: 'own',
          },
        ],
        rights: [
          {
            id: 'own',
            origin: 'original',
            creator: 'Test',
            license: 'LicenseRef-Test',
            proof: 'rights/approval.txt',
            commercialVideo: true,
            redistributeSource: true,
            redistributeRuntime: true,
            attribution: '',
          },
        ],
      }),
    );
    writeFileSync(join(packDir, 'pack.json'), JSON.stringify(raw));
    expect(() => buildPack(packDir)).toThrow(AssetBuildError);
  });

  it('packs rectangles deterministically without overlap', () => {
    const packer = new DeterministicShelfPacker();
    const layout = packer.pack(
      [
        { id: 'b', width: 64, height: 64 },
        { id: 'a', width: 32, height: 64 },
      ],
      { maxSize: 256, padding: 2, extrusion: 1 },
    );
    expect(layout.frames.map((f) => f.id)).toEqual(['a', 'b']);
    const [f0, f1] = layout.frames;
    expect(f0 !== undefined && f1 !== undefined).toBe(true);
    if (f0 !== undefined && f1 !== undefined) {
      const disjoint =
        f0.x + f0.width <= f1.x ||
        f1.x + f1.width <= f0.x ||
        f0.y + f0.height <= f1.y ||
        f1.y + f1.height <= f0.y;
      expect(disjoint).toBe(true);
    }
  });
});
