import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { sortDiagnostics, type EngineDiagnostic } from '@video-ai-engine/contracts';
import {
  parseAssetRef,
  validateDistCatalog,
  validatePackManifest,
  type AssetKind,
  type DistCatalogManifest,
  type PackAssetRecord,
  type PackManifest,
  type PackRightsRecord,
} from './manifest.js';

export interface CatalogEntry {
  readonly ref: string;
  readonly packId: string;
  readonly packVersion: string;
  readonly packRoot: string;
  readonly asset: PackAssetRecord;
  readonly rights: PackRightsRecord;
  readonly distFilePath?: string;
  readonly sha256?: string;
}

export interface CatalogQuery {
  readonly kind?: AssetKind;
  readonly tag?: string;
  readonly styleFamily?: string;
}

export interface LoadPacksOptions {
  readonly requireCommercialVideo?: boolean;
  readonly verifyDistHashes?: boolean;
}

export interface LoadPacksResult {
  readonly ok: boolean;
  readonly registry: CatalogRegistry;
  readonly errors: readonly EngineDiagnostic[];
}

function sha256File(filePath: string): string {
  const bytes = readFileSync(filePath);
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Ensures `relPath` is strictly relative, contains no traversal, is not a symlink,
 * and resolves inside `packRootReal`. Traces to BR-M1-003.
 */
export function resolveContainedFile(
  packRootReal: string,
  relPath: string,
): { readonly ok: true; readonly absPath: string } | { readonly ok: false; readonly reason: string } {
  if (isAbsolute(relPath)) {
    return { ok: false, reason: `Absolute path denied: ${relPath}` };
  }
  const normalizedParts = relPath.split(/[\\/]+/);
  if (normalizedParts.some((p) => p === '..')) {
    return { ok: false, reason: `Path traversal denied: ${relPath}` };
  }
  const candidate = resolve(packRootReal, relPath);
  const relToRoot = relative(packRootReal, candidate);
  if (relToRoot.startsWith('..') || isAbsolute(relToRoot)) {
    return { ok: false, reason: `Path escapes pack root: ${relPath}` };
  }
  if (!existsSync(candidate)) {
    return { ok: false, reason: `Missing referenced file: ${relPath}` };
  }

  // Walk segments from pack root to reject symlinks anywhere in the path.
  const segments = relToRoot.split(sep).filter(Boolean);
  let cursor = packRootReal;
  for (const seg of segments) {
    cursor = join(cursor, seg);
    if (lstatSync(cursor).isSymbolicLink()) {
      return { ok: false, reason: `Symlink denied inside pack: ${relPath}` };
    }
  }

  const realCandidate = realpathSync(candidate);
  const realRel = relative(packRootReal, realCandidate);
  if (realRel.startsWith('..') || isAbsolute(realRel)) {
    return { ok: false, reason: `Resolved realpath escapes pack root: ${relPath}` };
  }
  return { ok: true, absPath: realCandidate };
}

/**
 * Immutable read-only catalog registry. Traces to BR-M1-003.
 */
export class CatalogRegistry {
  private readonly entries = new Map<string, CatalogEntry>();

  constructor(entries: ReadonlyMap<string, CatalogEntry>) {
    this.entries = new Map(entries);
  }

  resolve(ref: string): CatalogEntry | undefined {
    const parsed = parseAssetRef(ref);
    if (!parsed) return undefined;
    return this.entries.get(parsed.ref);
  }

  inspect(ref: string): CatalogEntry | undefined {
    return this.resolve(ref);
  }

  list(query: CatalogQuery = {}): CatalogEntry[] {
    const items = [...this.entries.values()].filter((entry) => {
      if (query.kind !== undefined && entry.asset.kind !== query.kind) return false;
      if (query.styleFamily !== undefined && entry.asset.styleFamily !== query.styleFamily) {
        return false;
      }
      if (query.tag !== undefined && !entry.asset.tags.includes(query.tag)) return false;
      return true;
    });
    return items.sort((a, b) => a.ref.localeCompare(b.ref));
  }

  size(): number {
    return this.entries.size;
  }
}

interface LoadedPack {
  readonly key: string;
  readonly rootReal: string;
  readonly manifest: PackManifest;
  readonly distCatalog: DistCatalogManifest | null;
}

/**
 * Loads, validates, verifies integrity & DAG, and builds a CatalogRegistry.
 * Traces to BR-M1-003.
 */
export function loadPacks(
  packDirs: readonly string[],
  options: LoadPacksOptions = {},
): LoadPacksResult {
  const requireCommercialVideo = options.requireCommercialVideo ?? true;
  const verifyDistHashes = options.verifyDistHashes ?? true;
  const errors: EngineDiagnostic[] = [];
  const loadedPacks = new Map<string, LoadedPack>();

  for (const dir of packDirs) {
    const absDir = resolve(dir);
    if (!existsSync(absDir)) {
      errors.push({
        code: 'UNKNOWN_ASSET',
        path: absDir,
        message: `Pack directory not found: ${absDir}`,
      });
      continue;
    }

    const packRootReal = realpathSync(absDir);
    const manifestCheck = resolveContainedFile(packRootReal, 'pack.json');
    if (!manifestCheck.ok) {
      errors.push({
        code: 'INTEGRITY_FAILED',
        path: join(absDir, 'pack.json'),
        message: manifestCheck.reason,
      });
      continue;
    }

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(readFileSync(manifestCheck.absPath, 'utf8'));
    } catch (err: unknown) {
      errors.push({
        code: 'SCHEMA_INVALID',
        path: manifestCheck.absPath,
        message: `Invalid pack.json: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    if (!validatePackManifest(rawManifest)) {
      const detail = (validatePackManifest.errors ?? [])
        .map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`)
        .join('; ');
      errors.push({
        code: 'SCHEMA_INVALID',
        path: manifestCheck.absPath,
        message: `Invalid pack manifest: ${detail}`,
      });
      continue;
    }

    const packKey = `${rawManifest.id}@${rawManifest.version}`;
    if (loadedPacks.has(packKey)) {
      errors.push({
        code: 'DUPLICATE_ID',
        path: manifestCheck.absPath,
        message: `Duplicate pack version detected: ${packKey}`,
      });
      continue;
    }

    let distCatalog: DistCatalogManifest | null = null;
    const distPath = join(packRootReal, 'dist', 'catalog.json');
    if (existsSync(distPath)) {
      const distCheck = resolveContainedFile(packRootReal, 'dist/catalog.json');
      if (!distCheck.ok) {
        errors.push({
          code: 'INTEGRITY_FAILED',
          path: distPath,
          message: distCheck.reason,
        });
        continue;
      }
      let rawDist: unknown;
      try {
        rawDist = JSON.parse(readFileSync(distCheck.absPath, 'utf8'));
      } catch (err: unknown) {
        errors.push({
          code: 'INTEGRITY_FAILED',
          path: distCheck.absPath,
          message: `Invalid dist/catalog.json: ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }
      if (!validateDistCatalog(rawDist)) {
        errors.push({
          code: 'INTEGRITY_FAILED',
          path: distCheck.absPath,
          message: 'dist/catalog.json does not match schema v1.',
        });
        continue;
      }
      distCatalog = rawDist;
    }

    loadedPacks.set(packKey, {
      key: packKey,
      rootReal: packRootReal,
      manifest: rawManifest,
      distCatalog,
    });
  }

  // Validate pack dependency DAG (missing deps + cycles).
  for (const pack of loadedPacks.values()) {
    for (const dep of pack.manifest.dependencies) {
      const depKey = `${dep.id}@${dep.version}`;
      if (!loadedPacks.has(depKey)) {
        errors.push({
          code: 'UNKNOWN_ASSET',
          path: `${pack.key}/dependencies/${depKey}`,
          message: `Missing pack dependency: ${depKey}`,
        });
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfsCycle = (key: string): void => {
    if (visited.has(key)) return;
    if (visiting.has(key)) {
      errors.push({
        code: 'INTEGRITY_FAILED',
        path: `${key}/dependencies`,
        message: `Circular pack dependency detected involving ${key}`,
      });
      return;
    }
    visiting.add(key);
    const pack = loadedPacks.get(key);
    if (pack) {
      for (const dep of pack.manifest.dependencies) {
        const depKey = `${dep.id}@${dep.version}`;
        if (loadedPacks.has(depKey)) {
          dfsCycle(depKey);
        }
      }
    }
    visiting.delete(key);
    visited.add(key);
  };
  for (const key of loadedPacks.keys()) {
    dfsCycle(key);
  }

  // Build entries, validate rights, path containment, duplicates, and SHA-256 hashes.
  const entries = new Map<string, CatalogEntry>();
  for (const pack of loadedPacks.values()) {
    const rightsMap = new Map<string, PackRightsRecord>();
    for (const r of pack.manifest.rights) {
      if (rightsMap.has(r.id)) {
        errors.push({
          code: 'DUPLICATE_ID',
          path: `${pack.key}/rights/${r.id}`,
          message: `Duplicate rightsId "${r.id}" in pack ${pack.key}`,
        });
        continue;
      }
      const proofCheck = resolveContainedFile(pack.rootReal, r.proof);
      if (!proofCheck.ok) {
        errors.push({
          code: 'INTEGRITY_FAILED',
          path: `${pack.key}/rights/${r.id}`,
          message: proofCheck.reason,
        });
        continue;
      }
      rightsMap.set(r.id, r);
    }

    for (const asset of pack.manifest.assets) {
      const ref = `${asset.id}@${asset.version}`;
      if (entries.has(ref)) {
        errors.push({
          code: 'DUPLICATE_ID',
          path: `${pack.key}/assets/${ref}`,
          message: `Duplicate asset ref "${ref}" across loaded packs`,
        });
        continue;
      }

      const rights = rightsMap.get(asset.rightsId);
      if (!rights) {
        errors.push({
          code: 'RIGHTS_DENIED',
          path: `${pack.key}/assets/${ref}/rightsId`,
          message: `Unknown rightsId "${asset.rightsId}" for asset ${ref}`,
        });
        continue;
      }

      if (requireCommercialVideo && !rights.commercialVideo) {
        errors.push({
          code: 'RIGHTS_DENIED',
          path: `${pack.key}/assets/${ref}`,
          message: `Asset ${ref} does not grant commercialVideo rights`,
        });
        continue;
      }

      let pathFailed = false;
      for (const src of asset.source) {
        const srcCheck = resolveContainedFile(pack.rootReal, src);
        if (!srcCheck.ok) {
          errors.push({
            code: 'INTEGRITY_FAILED',
            path: `${pack.key}/assets/${ref}/source`,
            message: srcCheck.reason,
          });
          pathFailed = true;
        }
      }
      if (asset.thumbnail !== undefined) {
        const thumbCheck = resolveContainedFile(pack.rootReal, asset.thumbnail);
        if (!thumbCheck.ok) {
          errors.push({
            code: 'INTEGRITY_FAILED',
            path: `${pack.key}/assets/${ref}/thumbnail`,
            message: thumbCheck.reason,
          });
          pathFailed = true;
        }
      }
      if (pathFailed) continue;

      let distFilePath: string | undefined;
      let sha256: string | undefined;
      const distMeta = pack.distCatalog?.files[ref];
      if (distMeta !== undefined) {
        const distFileCheck = resolveContainedFile(pack.rootReal, distMeta.path);
        if (!distFileCheck.ok) {
          errors.push({
            code: 'INTEGRITY_FAILED',
            path: `${pack.key}/dist/${ref}`,
            message: distFileCheck.reason,
          });
          continue;
        }
        if (verifyDistHashes) {
          const actualHash = sha256File(distFileCheck.absPath);
          if (actualHash !== distMeta.sha256) {
            errors.push({
              code: 'INTEGRITY_FAILED',
              path: `${pack.key}/dist/${ref}`,
              message: `SHA-256 mismatch for ${ref}: expected ${distMeta.sha256}, got ${actualHash}`,
            });
            continue;
          }
        }
        distFilePath = distFileCheck.absPath;
        sha256 = distMeta.sha256;
      }

      entries.set(ref, {
        ref,
        packId: pack.manifest.id,
        packVersion: pack.manifest.version,
        packRoot: pack.rootReal,
        asset,
        rights,
        ...(distFilePath !== undefined ? { distFilePath } : {}),
        ...(sha256 !== undefined ? { sha256 } : {}),
      });
    }
  }

  const sortedErrors = sortDiagnostics(errors);
  return {
    ok: sortedErrors.length === 0,
    registry: new CatalogRegistry(entries),
    errors: sortedErrors,
  };
}
