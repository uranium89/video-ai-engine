import { lstatSync, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve } from 'node:path';

export const MAX_IMAGE_DIMENSION = 4096;
export const MAX_PACK_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB per docs/ARCHITECTURE.md §9
export const MAX_IMAGE_PIXELS = MAX_IMAGE_DIMENSION * MAX_IMAGE_DIMENSION;
export const ALLOWED_PACK_EXTENSIONS = new Set(['.png', '.json', '.txt', '.woff2', '.wav']);

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface PngHeaderInfo {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
}

export class AssetBuildError extends Error {
  readonly code: 'INTEGRITY_FAILED' | 'RIGHTS_DENIED' | 'RESOURCE_LIMIT' | 'SCHEMA_INVALID';
  constructor(
    code: 'INTEGRITY_FAILED' | 'RIGHTS_DENIED' | 'RESOURCE_LIMIT' | 'SCHEMA_INVALID',
    message: string,
  ) {
    super(message);
    this.name = 'AssetBuildError';
    this.code = code;
  }
}

/**
 * Resolves a relative pack file path safely inside `packRoot`.
 * Rejects absolute paths, `..` traversal, symlinks, and escaping realpath (BR-M2-004).
 */
export function resolveSafePackPath(packRoot: string, relPath: string): string {
  if (!relPath || isAbsolute(relPath) || relPath.includes('\0')) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Invalid pack path "${relPath}".`);
  }
  const normalizedSegments = relPath.split(/[\\/]+/);
  if (normalizedSegments.includes('..')) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Path traversal rejected: "${relPath}".`);
  }

  const realRoot = realpathSync(packRoot);
  const candidate = resolve(realRoot, relPath);
  const relCheck = relative(realRoot, candidate);
  if (relCheck.startsWith('..') || isAbsolute(relCheck)) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Path escapes pack root: "${relPath}".`);
  }

  const lst = lstatSync(candidate);
  if (lst.isSymbolicLink()) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Symlink rejected inside pack: "${relPath}".`);
  }
  if (!lst.isFile()) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Pack entry is not a regular file: "${relPath}".`);
  }

  const realTarget = realpathSync(candidate);
  const realRel = relative(realRoot, realTarget);
  if (realRel.startsWith('..') || isAbsolute(realRel)) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Realpath escapes pack root: "${relPath}".`);
  }

  return realTarget;
}

export function assertPermittedExtension(relPath: string): string {
  const ext = extname(relPath).toLowerCase();
  if (!ALLOWED_PACK_EXTENSIONS.has(ext)) {
    throw new AssetBuildError(
      'INTEGRITY_FAILED',
      `Disallowed pack file extension "${ext}" in "${relPath}".`,
    );
  }
  return ext;
}

/**
 * Inspects PNG signature + IHDR chunk to verify integrity and defend against decompression bombs.
 */
export function parseAndValidatePngHeader(bytes: Buffer, label: string): PngHeaderInfo {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Invalid PNG signature in "${label}".`);
  }
  const chunkLength = bytes.readUInt32BE(8);
  const chunkType = bytes.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR' || chunkLength < 13) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Missing or corrupt PNG IHDR in "${label}".`);
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes.readUInt8(24);
  const colorType = bytes.readUInt8(25);

  if (width === 0 || height === 0) {
    throw new AssetBuildError('INTEGRITY_FAILED', `Zero-dimension PNG in "${label}".`);
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    throw new AssetBuildError(
      'RESOURCE_LIMIT',
      `PNG "${label}" dimensions ${width}x${height} exceed ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}.`,
    );
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new AssetBuildError('RESOURCE_LIMIT', `PNG "${label}" exceeds pixel budget.`);
  }
  return { width, height, bitDepth, colorType };
}

export function checkFileSizeBudget(filePath: string, currentTotalBytes: number): number {
  const size = statSync(filePath).size;
  const nextTotal = currentTotalBytes + size;
  if (nextTotal > MAX_PACK_BYTES) {
    throw new AssetBuildError('RESOURCE_LIMIT', `Pack exceeds maximum size of ${MAX_PACK_BYTES} bytes.`);
  }
  return nextTotal;
}
