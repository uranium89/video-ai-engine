import { describe, expect, it } from 'vitest';
import {
  EXIT_CODES,
  exitCodeForError,
  sortDiagnostics,
  type EngineDiagnostic,
} from './errors.js';

describe('contracts/errors', () => {
  it('sorts diagnostics deterministically by path, code, and message', () => {
    const input: EngineDiagnostic[] = [
      { code: 'UNKNOWN_ASSET', path: '/scenes/1/background', message: 'missing b' },
      { code: 'SCHEMA_INVALID', path: '/scenes/0/durationFrames', message: 'bad int' },
      { code: 'DUPLICATE_ID', path: '/scenes/0/durationFrames', message: 'dup' },
    ];
    const sorted = sortDiagnostics(input);
    expect(sorted.map((d) => `${d.path}:${d.code}`)).toEqual([
      '/scenes/0/durationFrames:DUPLICATE_ID',
      '/scenes/0/durationFrames:SCHEMA_INVALID',
      '/scenes/1/background:UNKNOWN_ASSET',
    ]);
  });

  it('maps error codes to documented CLI exit codes', () => {
    expect(exitCodeForError('SCHEMA_INVALID')).toBe(EXIT_CODES.VALIDATION);
    expect(exitCodeForError('BACKEND_UNAVAILABLE')).toBe(EXIT_CODES.MISSING_DEPENDENCY);
    expect(exitCodeForError('VOICE_UNSUPPORTED')).toBe(EXIT_CODES.PROVIDER_FAILURE);
    expect(exitCodeForError('RESOURCE_LIMIT')).toBe(EXIT_CODES.RENDER_FAILURE);
  });
});
