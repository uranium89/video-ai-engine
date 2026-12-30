/**
 * Reserved engine error codes from docs/DSL.md §4.
 */
export type EngineErrorCode =
  | 'SCHEMA_INVALID'
  | 'DUPLICATE_ID'
  | 'UNKNOWN_ASSET'
  | 'RIGHTS_DENIED'
  | 'RIG_INCOMPATIBLE'
  | 'UNKNOWN_TARGET'
  | 'RANGE_INVALID'
  | 'TRACK_OVERLAP'
  | 'VOICE_UNSUPPORTED'
  | 'SPEECH_OVERRUN'
  | 'VISEME_MISSING'
  | 'TEMPLATE_OVERFLOW'
  | 'INTEGRITY_FAILED'
  | 'BACKEND_UNAVAILABLE'
  | 'RESOURCE_LIMIT';

/**
 * Stable CLI exit codes from docs/ARCHITECTURE.md §5.
 */
export const EXIT_CODES = {
  OK: 0,
  VALIDATION: 2,
  MISSING_DEPENDENCY: 3,
  PROVIDER_FAILURE: 4,
  RENDER_FAILURE: 5,
  VERIFY_FAILURE: 6,
  CANCELED: 130,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export interface EngineDiagnostic {
  readonly code: EngineErrorCode;
  readonly message: string;
  readonly path?: string;
  readonly sceneId?: string;
  readonly frame?: number;
  readonly hint?: string;
}

export interface ValidationReport {
  readonly valid: boolean;
  readonly errors: readonly EngineDiagnostic[];
  readonly warnings: readonly EngineDiagnostic[];
}

/**
 * Deterministic sort for diagnostics by path, then code, then message (docs/DSL.md §4).
 */
export function sortDiagnostics(items: readonly EngineDiagnostic[]): EngineDiagnostic[] {
  return [...items].sort((a, b) => {
    const pathCmp = (a.path ?? '').localeCompare(b.path ?? '');
    if (pathCmp !== 0) return pathCmp;
    const codeCmp = a.code.localeCompare(b.code);
    if (codeCmp !== 0) return codeCmp;
    return a.message.localeCompare(b.message);
  });
}

export function exitCodeForError(code: EngineErrorCode): ExitCode {
  switch (code) {
    case 'SCHEMA_INVALID':
    case 'DUPLICATE_ID':
    case 'UNKNOWN_ASSET':
    case 'RIGHTS_DENIED':
    case 'RIG_INCOMPATIBLE':
    case 'UNKNOWN_TARGET':
    case 'RANGE_INVALID':
    case 'TRACK_OVERLAP':
    case 'SPEECH_OVERRUN':
    case 'VISEME_MISSING':
    case 'TEMPLATE_OVERFLOW':
    case 'INTEGRITY_FAILED':
      return EXIT_CODES.VALIDATION;
    case 'VOICE_UNSUPPORTED':
      return EXIT_CODES.PROVIDER_FAILURE;
    case 'BACKEND_UNAVAILABLE':
      return EXIT_CODES.MISSING_DEPENDENCY;
    case 'RESOURCE_LIMIT':
      return EXIT_CODES.RENDER_FAILURE;
  }
}
