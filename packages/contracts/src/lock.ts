import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js';
import {
  sortDiagnostics,
  type EngineDiagnostic,
  type ValidationReport,
} from './errors.js';
import type { AudioCue, ExpressionKind, PropSource, TemplateKind, TransitionKind } from './schema.js';
import type { Fps, VisemeTiming, WordTiming } from './types.js';
import lockSchema from './lock.schema.json' with { type: 'json' };

export const LOCK_SCHEMA_VERSION = 1 as const;

export type MouthState =
  | 'rest'
  | 'open'
  | 'wide'
  | 'narrow'
  | 'rounded'
  | 'tongue'
  | 'teeth'
  | 'closed';

export interface LockedAssetRecord {
  readonly ref: string;
  readonly kind:
    | 'background'
    | 'character'
    | 'prop'
    | 'effect'
    | 'motion'
    | 'font'
    | 'template'
    | 'audio';
  readonly sha256: string;
  readonly bytes: number;
  readonly rightsId: string;
  readonly skeleton?: string;
  readonly manifestHash?: string;
}

export interface LockedSpeechRecord {
  readonly key: string;
  readonly sceneId: string;
  readonly actorId: string;
  readonly voice: string;
  readonly locale: string;
  readonly lipSync: boolean;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly pcmHash: string;
  readonly sampleRate: 48000;
  readonly channels: 1;
  readonly sampleCount: number;
  readonly words: readonly WordTiming[];
  readonly visemes: readonly VisemeTiming[];
}

export interface LockedMouthKey {
  readonly frame: number;
  readonly mouth: MouthState;
}

export interface LockedMotionClip {
  readonly preset: string;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface LockedExpressionSpan {
  readonly expression: ExpressionKind;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface LockedActorRecord {
  readonly id: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly z: number;
  readonly motions: readonly LockedMotionClip[];
  readonly expressions: readonly LockedExpressionSpan[];
  readonly mouthSchedule: readonly LockedMouthKey[];
}

export interface LockedCaptionSpan {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly text: string;
}

export interface LockedCameraPlan {
  readonly preset: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly from: {
    readonly center: readonly [number, number];
    readonly zoom: number;
  };
  readonly to: {
    readonly center: readonly [number, number];
    readonly zoom: number;
  };
}

export interface LockedPrimitiveBase {
  readonly id: string;
  readonly kind: string;
  readonly z: number;
  readonly [key: string]: unknown;
}

export interface LockedProp extends PropSource {
  readonly bounds: { readonly width: number; readonly height: number };
  readonly anchor: { readonly x: number; readonly y: number };
}

export interface LockedSceneRecord {
  readonly id: string;
  readonly template: TemplateKind;
  readonly globalStartFrame: number;
  readonly durationFrames: number;
  readonly props?: readonly LockedProp[];
  readonly backgroundRef: string;
  readonly transition: {
    readonly kind: TransitionKind;
    readonly durationFrames: number;
  };
  readonly camera: LockedCameraPlan;
  readonly primitives: readonly LockedPrimitiveBase[];
  readonly actors: readonly LockedActorRecord[];
  readonly captions: readonly LockedCaptionSpan[];
}

export interface ProjectLock {
  readonly audio?: readonly AudioCue[];
  readonly version: typeof LOCK_SCHEMA_VERSION;
  readonly lockHash: string;
  readonly sourceHash: string;
  readonly compilerVersion: string;
  readonly templateVersion: string;
  readonly projectId: string;
  readonly seed: number;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly totalFrames: number;
  readonly totalSamples: number;
  readonly assets: readonly LockedAssetRecord[];
  readonly speech: readonly LockedSpeechRecord[];
  readonly scenes: readonly LockedSceneRecord[];
}

const UNPAIRED_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function canonicalizeValue(value: unknown, path: string): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Non-finite number at ${path || '/'}: ${value}`);
    }
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new RangeError(`Unsafe integer at ${path || '/'}: ${value}`);
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === 'string') {
    if (UNPAIRED_SURROGATE_RE.test(value)) {
      throw new RangeError(`Unpaired UTF-16 surrogate at ${path || '/'}`);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) => canonicalizeValue(item, `${path}/${idx}`));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    for (const key of sortedKeys) {
      if (UNPAIRED_SURROGATE_RE.test(key)) {
        throw new RangeError(`Unpaired UTF-16 surrogate in object key at ${path || '/'}`);
      }
      const entry = record[key];
      if (entry === undefined) continue;
      out[key] = canonicalizeValue(entry, `${path}/${key}`);
    }
    return out;
  }
  throw new TypeError(`Unsupported canonical JSON value type "${typeof value}" at ${path || '/'}`);
}

/**
 * Canonical JSON serialization per docs/ARCHITECTURE.md §5 and BR-M2-007:
 * - recursively sorts object keys
 * - preserves array order
 * - rejects NaN, +/-Infinity, unsafe integers, and unpaired UTF-16 surrogates
 * - normalizes -0 to 0
 */
export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value, ''));
}

const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
});

const compiledLockValidator = ajv.compile<ProjectLock>(lockSchema);

function formatLockError(err: ErrorObject): EngineDiagnostic {
  const path =
    err.keyword === 'additionalProperties'
      ? `${err.instancePath}/${(err.params as { additionalProperty?: string }).additionalProperty ?? ''}`
      : err.instancePath || '/';
  return {
    code: 'INTEGRITY_FAILED',
    path,
    message: err.message ?? `Lock schema violation (${err.keyword})`,
    hint: 'Re-generate the lock file with `video lock`; do not manually edit lock files.',
  };
}

/**
 * Validates a parsed lock object strictly against docs/schemas/lock.schema.json.
 * Traces to BR-M2-007.
 */
export function validateProjectLockSchema(input: unknown): ValidationReport {
  try {
    // Enforce canonical numeric & Unicode invariants before schema validation.
    canonicalJsonStringify(input);
  } catch (err: unknown) {
    return {
      valid: false,
      errors: [
        {
          code: 'INTEGRITY_FAILED',
          path: '/',
          message: err instanceof Error ? err.message : String(err),
          hint: 'Ensure lock contains only finite numbers, safe integers, and valid Unicode strings.',
        },
      ],
      warnings: [],
    };
  }

  const ok = compiledLockValidator(input);
  if (ok) {
    return { valid: true, errors: [], warnings: [] };
  }
  const diagnostics = (compiledLockValidator.errors ?? []).map(formatLockError);
  return {
    valid: false,
    errors: sortDiagnostics(diagnostics),
    warnings: [],
  };
}
