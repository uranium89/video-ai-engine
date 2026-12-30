import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAndValidateProjectJson, validateProjectSchema } from './schema.js';

const repoRoot = resolve(import.meta.dirname, '../../..');
const exampleProjectRaw = readFileSync(resolve(repoRoot, 'docs/examples/project.json'), 'utf8');
const canonicalSchemaRaw = readFileSync(
  resolve(repoRoot, 'docs/schemas/project.schema.json'),
  'utf8',
);
const bundledSchemaRaw = readFileSync(
  resolve(import.meta.dirname, 'project.schema.json'),
  'utf8',
);

function cloneExample(): Record<string, unknown> {
  return JSON.parse(exampleProjectRaw) as Record<string, unknown>;
}

describe('BR-M1-001: project JSON Schema 2020-12 strict validator', () => {
  it('keeps bundled schema copy identical to docs/schemas/project.schema.json', () => {
    expect(bundledSchemaRaw).toBe(canonicalSchemaRaw);
  });

  it('accepts docs/examples/project.json fixture', () => {
    const { report, project } = parseAndValidateProjectJson(exampleProjectRaw);
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(project?.id).toBe('starter-demo');
    expect(project?.scenes).toHaveLength(2);
  });

  it('rejects malformed JSON syntax', () => {
    const { report, project } = parseAndValidateProjectJson('{invalid');
    expect(report.valid).toBe(false);
    expect(project).toBeNull();
    expect(report.errors[0]?.code).toBe('SCHEMA_INVALID');
  });

  it('rejects oversized JSON payloads over 10 MiB', () => {
    const huge = `"${'a'.repeat(10 * 1024 * 1024 + 1)}"`;
    const { report } = parseAndValidateProjectJson(huge);
    expect(report.valid).toBe(false);
    expect(report.errors[0]?.code).toBe('RESOURCE_LIMIT');
  });

  const invalidCases: Array<{ name: string; mutate: (p: Record<string, unknown>) => void }> = [
    { name: 'wrong schemaVersion', mutate: (p) => { p.schemaVersion = 2; } },
    { name: 'uppercase project id', mutate: (p) => { p.id = 'InvalidID'; } },
    { name: 'odd profile width', mutate: (p) => { (p.profile as Record<string, unknown>).width = 1921; } },
    { name: 'odd profile height', mutate: (p) => { (p.profile as Record<string, unknown>).height = 1081; } },
    { name: 'unsupported fps 25', mutate: (p) => { (p.profile as Record<string, unknown>).fps = 25; } },
    { name: 'width > 4096', mutate: (p) => { (p.profile as Record<string, unknown>).width = 4098; } },
    { name: 'negative seed', mutate: (p) => { p.seed = -1; } },
    { name: 'empty scenes array', mutate: (p) => { p.scenes = []; } },
    { name: 'unknown top-level property', mutate: (p) => { p.extraField = true; } },
    {
      name: 'unknown nested scene property',
      mutate: (p) => {
        ((p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>).script = 'eval()';
      },
    },
    {
      name: 'template/content kind mismatch',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        s.content = { kind: 'title', heading: 'Wrong' };
      },
    },
    {
      name: 'presenter scene with zero actors',
      mutate: (p) => {
        ((p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>).actors = [];
      },
    },
    {
      name: 'cut transition with non-zero duration',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        s.transition = { kind: 'cut', durationFrames: 5 };
      },
    },
    {
      name: 'crossfade transition with zero duration',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[1] as Record<string, unknown>;
        s.transition = { kind: 'crossfade', durationFrames: 0 };
      },
    },
    {
      name: 'SemVer range in background ref',
      mutate: (p) => {
        ((p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>).background =
          'starter.studio@^1.0.0';
      },
    },
    {
      name: 'negative motion startFrame',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        ((s.motions as Record<string, unknown>[])[0] as Record<string, unknown>).startFrame = -1;
      },
    },
    {
      name: 'zero motion durationFrames',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        ((s.motions as Record<string, unknown>[])[0] as Record<string, unknown>).durationFrames = 0;
      },
    },
    {
      name: 'invalid expression enum',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        ((s.expressions as Record<string, unknown>[])[0] as Record<string, unknown>).expression =
          'angry';
      },
    },
    {
      name: 'invalid speech locale format',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[0] as Record<string, unknown>;
        ((s.speech as Record<string, unknown>[])[0] as Record<string, unknown>).locale = 'en_us';
      },
    },
    {
      name: 'chart with empty series',
      mutate: (p) => {
        const s = (p.scenes as Record<string, unknown>[])[1] as Record<string, unknown>;
        (s.content as Record<string, unknown>).series = [];
      },
    },
    {
      name: 'non-finite NaN seed',
      mutate: (p) => {
        p.seed = Number.NaN;
      },
    },
    {
      name: 'coercion blocked for string fps',
      mutate: (p) => {
        (p.profile as Record<string, unknown>).fps = '30';
      },
    },
  ];

  for (const tc of invalidCases) {
    it(`rejects ${tc.name}`, () => {
      const fixture = cloneExample();
      tc.mutate(fixture);
      const report = validateProjectSchema(fixture);
      expect(report.valid).toBe(false);
      expect(report.errors.length).toBeGreaterThan(0);
      expect(report.errors.every((e) => e.code === 'SCHEMA_INVALID')).toBe(true);
    });
  }

  it('BR-M1-005: sorts diagnostics deterministically by path, code, message', () => {
    const fixture = cloneExample();
    fixture.seed = -1;
    fixture.id = 'BAD';
    const report1 = validateProjectSchema(fixture);
    const report2 = validateProjectSchema(fixture);
    expect(report1.errors).toEqual(report2.errors);
    expect(report1.errors.length).toBeGreaterThanOrEqual(2);
    const paths = report1.errors.map((e) => e.path ?? '');
    expect(paths).toEqual([...paths].sort((a, b) => a.localeCompare(b)));
  });
});
