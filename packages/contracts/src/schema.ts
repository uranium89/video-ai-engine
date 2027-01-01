import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {
  sortDiagnostics,
  type EngineDiagnostic,
  type ValidationReport,
} from './errors.js';
import type { Fps } from './types.js';
import projectSchema from './project.schema.json' with { type: 'json' };

export const MAX_PROJECT_JSON_BYTES = 10 * 1024 * 1024; // 10 MiB per docs/ARCHITECTURE.md §9

export type TemplateKind =
  | 'presenter'
  | 'dialogue'
  | 'title'
  | 'comparison'
  | 'chart'
  | 'diagram';

export type ExpressionKind = 'neutral' | 'happy' | 'concerned' | 'surprised';

export type TransitionKind =
  | 'cut'
  | 'fade'
  | 'crossfade'
  | 'slide-left'
  | 'slide-right'
  | 'wipe';

export interface ProjectProfile {
  readonly width: number;
  readonly height: number;
  readonly fps: Fps;
}

export interface ActorSource {
  readonly id: string;
  readonly asset: string;
  readonly position: readonly [number, number];
  readonly scale: number;
  readonly z: number;
}

export interface PropKeyframe {
  readonly frame: number;
  readonly position?: readonly [number, number];
  readonly scale?: number;
  readonly rotation?: number;
  readonly opacity?: number;
}

export interface PropSource extends ActorSource {
  readonly rotation?: number;
  readonly opacity?: number;
  readonly keyframes?: readonly PropKeyframe[];
}

export interface MotionSource {
  readonly actor: string;
  readonly preset: string;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface ExpressionSource {
  readonly actor: string;
  readonly expression: ExpressionKind;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface SpeechSource {
  readonly actor: string;
  readonly voice: string;
  readonly locale: string;
  readonly text: string;
  readonly lipSync: boolean;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface CameraKeyframe {
  readonly center: readonly [number, number];
  readonly zoom: number;
}

export interface CameraSource {
  readonly preset: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly from: CameraKeyframe;
  readonly to: CameraKeyframe;
}

export interface TransitionSource {
  readonly kind: TransitionKind;
  readonly durationFrames: number;
}

export interface PresenterContent {
  readonly kind: 'presenter';
  readonly heading: string;
  readonly body?: string;
}

export interface TitleContent {
  readonly kind: 'title';
  readonly heading: string;
  readonly body?: string;
}

export interface DialogueContent {
  readonly kind: 'dialogue';
  readonly heading?: string;
}

export interface ComparisonItem {
  readonly label: string;
  readonly value: number;
  readonly unit: string;
}

export interface ComparisonContent {
  readonly kind: 'comparison';
  readonly heading: string;
  readonly items: readonly [ComparisonItem, ComparisonItem];
}

export interface ChartSeriesPoint {
  readonly label: string;
  readonly value: number;
}

export interface ChartContent {
  readonly kind: 'chart';
  readonly heading: string;
  readonly yLabel: string;
  readonly unit: string;
  readonly chartType: 'bar' | 'line';
  readonly series: readonly ChartSeriesPoint[];
}

export interface DiagramNode {
  readonly id: string;
  readonly label: string;
}

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
}

export interface DiagramContent {
  readonly kind: 'diagram';
  readonly heading: string;
  readonly nodes: readonly DiagramNode[];
  readonly edges: readonly DiagramEdge[];
}

export type SceneContent =
  | PresenterContent
  | TitleContent
  | DialogueContent
  | ComparisonContent
  | ChartContent
  | DiagramContent;

export interface SceneSource {
  readonly music?: MusicSource;
  readonly sfx?: readonly SoundSource[];
  readonly id: string;
  readonly durationFrames: number;
  readonly template: TemplateKind;
  readonly background: string;
  readonly props?: readonly PropSource[];
  readonly actors: readonly ActorSource[];
  readonly motions: readonly MotionSource[];
  readonly expressions: readonly ExpressionSource[];
  readonly speech: readonly SpeechSource[];
  readonly camera: CameraSource;
  readonly transition: TransitionSource;
  readonly content: SceneContent;
}

export interface ProjectSource {
  readonly autoAudio?: boolean;
  readonly music?: MusicSource;
  readonly schemaVersion: 1;
  readonly id: string;
  readonly profile: ProjectProfile;
  readonly seed: number;
  readonly scenes: readonly SceneSource[];
}

const ajv = new Ajv2020({
  strict: true,
  // docs/schemas/project.schema.json uses if/then refinements inside allOf that omit redundant
  // type keywords already enforced by the base property schema. Keep all other strict checks on.
  strictTypes: false,
  allErrors: true,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
});
addFormats.default(ajv);

const compiledValidator = ajv.compile<ProjectSource>(projectSchema);

function findNonFinitePath(value: unknown, path: string): string | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? null : path || '/';
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findNonFinitePath(value[i], `${path}/${i}`);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      const hit = findNonFinitePath(entry, `${path}/${key}`);
      if (hit !== null) return hit;
    }
  }
  return null;
}

function hintForAjvError(err: ErrorObject): string {
  switch (err.keyword) {
    case 'additionalProperties': {
      const prop = (err.params as { additionalProperty?: string }).additionalProperty;
      return `Remove unknown property "${prop ?? ''}" or check docs/DSL.md v1.`;
    }
    case 'required': {
      const prop = (err.params as { missingProperty?: string }).missingProperty;
      return `Add required property "${prop ?? ''}".`;
    }
    case 'pattern':
      return 'Check identifier/SemVer/locale formatting in docs/DSL.md §1.';
    case 'multipleOf':
      return 'Video dimensions must be even integers.';
    case 'enum':
    case 'const':
      return 'Use one of the allowed literal values defined by schema v1.';
    default:
      return 'Verify field matches docs/schemas/project.schema.json.';
  }
}

function formatAjvError(err: ErrorObject): EngineDiagnostic {
  const path =
    err.keyword === 'additionalProperties'
      ? `${err.instancePath}/${(err.params as { additionalProperty?: string }).additionalProperty ?? ''}`
      : err.instancePath || '/';
  return {
    code: 'SCHEMA_INVALID',
    path,
    message: err.message ?? `Schema violation (${err.keyword})`,
    hint: hintForAjvError(err),
  };
}

/**
 * Validates raw JSON text size and parses JSON strictly before schema validation.
 * Traces to BR-M1-001.
 */
export function parseAndValidateProjectJson(rawJson: string): {
  readonly report: ValidationReport;
  readonly project: ProjectSource | null;
} {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength > MAX_PROJECT_JSON_BYTES) {
    return {
      report: {
        valid: false,
        errors: [
          {
            code: 'RESOURCE_LIMIT',
            path: '/',
            message: `Project JSON exceeds maximum size of ${MAX_PROJECT_JSON_BYTES} bytes (${byteLength} bytes).`,
            hint: 'Reduce project file size below 10 MiB.',
          },
        ],
        warnings: [],
      },
      project: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err: unknown) {
    return {
      report: {
        valid: false,
        errors: [
          {
            code: 'SCHEMA_INVALID',
            path: '/',
            message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
            hint: 'Fix JSON syntax errors before validating.',
          },
        ],
        warnings: [],
      },
      project: null,
    };
  }

  const report = validateProjectSchema(parsed);
  return {
    report,
    project: report.valid ? (parsed as ProjectSource) : null,
  };
}

/**
 * Validates a parsed value against docs/schemas/project.schema.json using Ajv 2020-12 strict mode.
 * Does not mutate, coerce, or apply defaults. Traces to BR-M1-001 and BR-M1-005.
 */
export function validateProjectSchema(input: unknown): ValidationReport {
  const nonFinitePath = findNonFinitePath(input, '');
  if (nonFinitePath !== null) {
    return {
      valid: false,
      errors: [
        {
          code: 'SCHEMA_INVALID',
          path: nonFinitePath,
          message: 'Value must be a finite number (NaN and Infinity are not allowed).',
          hint: 'Replace NaN or Infinity with a finite numeric value.',
        },
      ],
      warnings: [],
    };
  }

  const ok = compiledValidator(input);
  if (ok) {
    return { valid: true, errors: [], warnings: [] };
  }

  const diagnostics = (compiledValidator.errors ?? []).map(formatAjvError);
  return {
    valid: false,
    errors: sortDiagnostics(diagnostics),
    warnings: [],
  };
}

export interface MusicSource {
  readonly asset: string;
  readonly volume?: number;
  readonly loop?: boolean;
  readonly ducking?: boolean;
  readonly fadeInFrames?: number;
  readonly fadeOutFrames?: number;
}
export interface SoundSource {
  readonly asset: string;
  readonly volume?: number;
  readonly startFrame: number;
}
export interface AudioCue extends MusicSource {
  readonly kind: 'music' | 'sfx';
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly offsetFrames: number;
}
