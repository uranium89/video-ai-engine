import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolveContainedFile } from '@video-ai-engine/catalog';
import {
  skeletonRef, STARTER_HUMANOID_SKELETON, textureKey,
  type CutoutFrame, type CutoutSkin,
} from '@video-ai-engine/rig';
import { AssetBuildError, parseAndValidatePngHeader } from './security.js';

export type { CutoutSkins, CutoutSkin } from '@video-ai-engine/rig';

const required = [
  'head', 'body', 'neck', 'arm-upper', 'arm-lower', 'hand', 'point', 'wave', 'palm',
  'waist', 'thigh', 'shin', 'knee', 'foot',
  'eyes-open', 'eyes-blink', 'eyes-happy', 'eyes-concerned', 'eyes-surprised',
  'brows-neutral', 'brows-happy', 'brows-concerned', 'brows-surprised',
  'mouth-rest', 'mouth-open', 'mouth-wide', 'mouth-narrow', 'mouth-rounded', 'mouth-tongue',
  'mouth-teeth', 'mouth-closed',
];

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function frameTuple(v: unknown): v is CutoutFrame {
  return Array.isArray(v) && v.length === 9 &&
    v.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 4096);
}

function validFrame(v: unknown, sizes: readonly {width: number; height: number}[]): v is CutoutFrame {
  if (!frameTuple(v)) return false;
  const [page, x, y, w, h, , , dw, dh] = v;
  const size = sizes[page];
  return !!size && x >= 0 && y >= 0 && w > 0 && h > 0 &&
    x + w <= size.width && y + h <= size.height && dw > 0 && dh > 0;
}

/** The locked primary JSON pins both complete PNGs, including unused states, and every pivot. */
export function readCutout(
  root: string, descriptor: string, ref: string, skeleton: string | undefined,
  sourceTextures?: readonly string[],
): {skin: CutoutSkin; files: Record<string, string>} {
  function reject(message: string): never {
    throw new AssetBuildError('INTEGRITY_FAILED', `Invalid cutout ${ref}: ${message}`);
  }
  if (statSync(descriptor).size > 65536) reject('descriptor too large');
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(descriptor, 'utf8'));
  } catch {
    reject('unreadable descriptor JSON');
  }
  if (!record(data) || Object.keys(data).length !== 5 || data.id !== ref ||
      data.skeleton !== skeleton || skeleton !== skeletonRef(STARTER_HUMANOID_SKELETON) ||
      typeof data.flipFoot !== 'boolean' || !record(data.frames) ||
      !Array.isArray(data.textures) || data.textures.length !== 2) {
    reject('check the actor ID, skeleton, frames and two texture hashes');
  }
  const files: Record<string, string> = {};
  const textures: string[] = [];
  const sizes = data.textures.map((hash: unknown, index: number) => {
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) reject('invalid texture hash');
    if (sourceTextures && hash !== sourceTextures[index]) reject('source texture hash mismatch');
    const entry = resolveContainedFile(root, `assets/${hash}.png`);
    if (!entry.ok) reject(entry.reason);
    const info = statSync(entry.absPath);
    if (!info.isFile() || info.size > 80 * 1024 * 1024) reject('invalid texture file');
    const bytes = readFileSync(entry.absPath);
    if (createHash('sha256').update(bytes).digest('hex') !== hash) reject('texture hash mismatch');
    const dimensions = parseAndValidatePngHeader(bytes, ref);
    if (dimensions.colorType !== 6 || dimensions.bitDepth !== 8) reject('expected an RGBA8 texture');
    files[textureKey(ref, index)] = entry.absPath;
    textures.push(hash);
    return dimensions;
  });
  const frames: Record<string, CutoutFrame> = {};
  for (const key of required) {
    const rect = data.frames[key];
    if (!validFrame(rect, sizes)) reject(`missing or invalid frame ${key}`);
    frames[key] = rect;
  }
  if (Object.keys(data.frames).length !== required.length) reject('unknown frame');
  return {skin: {id: ref, skeleton, flipFoot: data.flipFoot, textures, frames}, files};
}
