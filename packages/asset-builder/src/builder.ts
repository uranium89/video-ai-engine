import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { readCutout } from './cutout.js';
import {
  validatePackManifest,
  type DistAssetFile,
  type DistCatalogManifest,
  type PackManifest,
} from '@video-ai-engine/catalog';
import {
  DeterministicShelfPacker,
  type AtlasInputRect,
  type AtlasLayout,
  type AtlasPacker,
} from './packer.js';
import {
  AssetBuildError,
  assertPermittedExtension,
  checkFileSizeBudget,
  parseAndValidatePngHeader,
  resolveSafePackPath,
} from './security.js';

export interface BuildPackOptions {
  readonly packer?: AtlasPacker;
  readonly atlasMaxSize?: number;
  readonly atlasPadding?: number;
  readonly atlasExtrusion?: number;
}

export interface BuildPackResult {
  readonly packId: string;
  readonly packVersion: string;
  readonly distDir: string;
  readonly catalogHash: string;
  readonly assetCount: number;
  readonly atlasLayout: AtlasLayout | null;
  readonly packerName: string;
  readonly files: Readonly<Record<string, DistAssetFile>>;
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function formatNotices(manifest: PackManifest): string {
  const lines = [
    `# Third-Party & Original Asset Notices`,
    `Pack: ${manifest.id}@${manifest.version}`,
    ``,
  ];
  for (const r of [...manifest.rights].sort((a, b) => a.id.localeCompare(b.id))) {
    lines.push(`## Rights ID: ${r.id}`);
    lines.push(`- Origin: ${r.origin}`);
    lines.push(`- Creator: ${r.creator}`);
    lines.push(`- License: ${r.license}`);
    lines.push(`- Commercial video: ${r.commercialVideo ? 'yes' : 'no'}`);
    lines.push(`- Redistribute source: ${r.redistributeSource ? 'yes' : 'no'}`);
    lines.push(`- Redistribute runtime: ${r.redistributeRuntime ? 'yes' : 'no'}`);
    if (r.attribution) {
      lines.push(`- Attribution: ${r.attribution}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Deterministic 7-step pack builder per docs/ASSETS.md §3 & BR-M2-004.
 * Stages outputs into a temp directory inside `packRoot` and atomically renames to `dist`.
 */
export function buildPack(packRoot: string, options: BuildPackOptions = {}): BuildPackResult {
  const packer = options.packer ?? new DeterministicShelfPacker();
  const manifestPath = resolveSafePackPath(packRoot, 'pack.json');
  const rawManifest = readFileSync(manifestPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawManifest);
  } catch (err: unknown) {
    throw new AssetBuildError(
      'SCHEMA_INVALID',
      `Invalid pack.json: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!validatePackManifest(parsed)) {
    const details = (validatePackManifest.errors ?? [])
      .map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`)
      .join('; ');
    throw new AssetBuildError('SCHEMA_INVALID', `Invalid pack manifest: ${details}`);
  }
  const manifest = parsed;

  const rightsIds = new Set<string>();
  for (const r of manifest.rights) {
    if (rightsIds.has(r.id)) {
      throw new AssetBuildError('SCHEMA_INVALID', `Duplicate rightsId "${r.id}".`);
    }
    resolveSafePackPath(packRoot, r.proof);
    rightsIds.add(r.id);
  }

  const stageDir = join(packRoot, `.dist-staging-${process.pid}`);
  const finalDistDir = join(packRoot, 'dist');
  const assetsDir = join(stageDir, 'assets');
  const atlasesDir = join(stageDir, 'atlases');
  const thumbsDir = join(stageDir, 'thumbnails');

  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(assetsDir, { recursive: true });
  mkdirSync(atlasesDir, { recursive: true });
  mkdirSync(thumbsDir, { recursive: true });

  let totalBytes = 0;
  const distFiles: Record<string, DistAssetFile> = {};
  const atlasRects: AtlasInputRect[] = [];

  try {
    const sortedAssets = [...manifest.assets].sort((a, b) =>
      `${a.id}@${a.version}`.localeCompare(`${b.id}@${b.version}`),
    );

    for (const asset of sortedAssets) {
      const ref = `${asset.id}@${asset.version}`;
      if (!rightsIds.has(asset.rightsId)) {
        throw new AssetBuildError(
          'RIGHTS_DENIED',
          `Asset "${ref}" references unknown rightsId "${asset.rightsId}".`,
        );
      }

      const primaryRel = asset.source[0];
      if (primaryRel === undefined) {
        throw new AssetBuildError('SCHEMA_INVALID', `Asset "${ref}" has empty source list.`);
      }

      const sourceHashes: string[] = [];
      for (const rel of asset.source) {
        const ext = assertPermittedExtension(rel);
        const safePath = resolveSafePackPath(packRoot, rel);
        totalBytes = checkFileSizeBudget(safePath, totalBytes);
        const bytes = readFileSync(safePath);

        if (asset.kind === 'audio' || ext === '.wav') {
          if (asset.kind !== 'audio' || ext !== '.wav' || asset.source.length !== 1 ||
              bytes.length <= 44 || bytes.length % 2 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
              bytes.toString('ascii', 8, 16) !== 'WAVEfmt ' || bytes.readUInt32LE(16) !== 16 ||
              bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 ||
              bytes.readUInt32LE(24) !== 48000 || bytes.readUInt16LE(34) !== 16 ||
              bytes.toString('ascii', 36, 40) !== 'data' || bytes.readUInt32LE(40) !== bytes.length - 44) {
            throw new AssetBuildError('SCHEMA_INVALID', ref + ' requires a canonical 48 kHz mono PCM16 WAV.');
          }
        }

        if (ext === '.png') {
          const info = parseAndValidatePngHeader(bytes, `${ref}:${rel}`);
          if (asset.kind === 'character' || asset.kind === 'prop') {
            atlasRects.push({
              id: `${ref}:${rel}`,
              width: info.width,
              height: info.height,
            });
          }
        }

        const hash = sha256Hex(bytes);
        sourceHashes.push(hash);
        const outRel = `dist/assets/${hash}${ext}`;
        const outAbs = join(assetsDir, `${hash}${ext}`);
        if (!existsSync(outAbs)) {
          writeFileSync(outAbs, bytes);
        }

        if (rel === primaryRel) {
          distFiles[ref] = {
            path: outRel,
            sha256: hash,
            bytes: bytes.byteLength,
          };
        }
      }

      if (asset.kind === 'character' && asset.tags.includes('cutout-v1')) {
        if (!primaryRel.endsWith('.json') || asset.source.length !== 3 ||
            !asset.source.slice(1).every((rel) => rel.endsWith('.png'))) {
          throw new AssetBuildError('SCHEMA_INVALID', `Expected a skin and two textures for ${ref}`);
        }
        readCutout(realpathSync(stageDir), join(assetsDir, `${sourceHashes[0]}.json`), ref,
          asset.skeleton, sourceHashes.slice(1));
      }

      if (asset.thumbnail !== undefined) {
        const thumbExt = assertPermittedExtension(asset.thumbnail);
        const thumbSafe = resolveSafePackPath(packRoot, asset.thumbnail);
        totalBytes = checkFileSizeBudget(thumbSafe, totalBytes);
        const thumbBytes = readFileSync(thumbSafe);
        if (thumbExt === '.png') {
          parseAndValidatePngHeader(thumbBytes, `${ref}:thumbnail`);
        }
        const thumbHash = sha256Hex(thumbBytes);
        const thumbOut = join(thumbsDir, `${thumbHash}${thumbExt}`);
        if (!existsSync(thumbOut)) {
          copyFileSync(thumbSafe, thumbOut);
        }
      }
    }

    let atlasLayout: AtlasLayout | null = null;
    if (atlasRects.length > 0) {
      atlasLayout = packer.pack(atlasRects, {
        maxSize: options.atlasMaxSize ?? 4096,
        padding: options.atlasPadding ?? 2,
        extrusion: options.atlasExtrusion ?? 1,
      });
      writeFileSync(
        join(atlasesDir, `${manifest.id}.atlas.json`),
        JSON.stringify(
          {
            schemaVersion: 1,
            packer: packer.name,
            packId: manifest.id,
            packVersion: manifest.version,
            ...atlasLayout,
          },
          null,
          2,
        ),
        'utf8',
      );
    }

    const catalog: DistCatalogManifest = {
      schemaVersion: 1,
      packId: manifest.id,
      packVersion: manifest.version,
      files: distFiles,
    };
    const catalogJson = JSON.stringify(catalog, null, 2);
    const catalogHash = sha256Hex(Buffer.from(catalogJson, 'utf8'));
    writeFileSync(join(stageDir, 'catalog.json'), catalogJson, 'utf8');
    writeFileSync(join(stageDir, 'THIRD_PARTY_NOTICES.txt'), formatNotices(manifest), 'utf8');

    // Atomic swap into finalDistDir.
    const backupDir = join(packRoot, `.dist-old-${process.pid}`);
    rmSync(backupDir, { recursive: true, force: true });
    if (existsSync(finalDistDir)) {
      renameSync(finalDistDir, backupDir);
    }
    renameSync(stageDir, finalDistDir);
    rmSync(backupDir, { recursive: true, force: true });

    return {
      packId: manifest.id,
      packVersion: manifest.version,
      distDir: finalDistDir,
      catalogHash,
      assetCount: sortedAssets.length,
      atlasLayout,
      packerName: packer.name,
      files: distFiles,
    };
  } catch (err: unknown) {
    rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}
