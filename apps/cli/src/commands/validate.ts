import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EXIT_CODES,
  parseAndValidateProjectJson,
  type ValidationReport,
} from '@video-ai-engine/contracts';
import { loadPacks } from '@video-ai-engine/catalog';
import { validateProjectSemantics } from '@video-ai-engine/compiler';

export function getFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

/** Dependencies are always supplied explicitly, never resolved from untrusted pack paths. */
export function getPackDirs(args: readonly string[], fallback = 'packs/starter'): string[] {
  const dirs = args.flatMap((arg, i) => arg === '--pack' ? [args[i + 1] ?? ''] : []);
  return dirs.length ? dirs : fallback ? [fallback] : [];
}

export function runValidateCommand(args: readonly string[], jsonFlag: boolean): number {
  const projectPath = args.find((a) => !a.startsWith('-'));
  if (!projectPath) {
    process.stderr.write('Usage: video validate <project.json> [--pack <dir>] [--json]\n');
    return EXIT_CODES.VALIDATION;
  }

  const absProject = resolve(projectPath);
  if (!existsSync(absProject)) {
    const report: ValidationReport = {
      valid: false,
      errors: [
        {
          code: 'UNKNOWN_ASSET',
          path: absProject,
          message: `Project file not found: ${absProject}`,
        },
      ],
      warnings: [],
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return EXIT_CODES.VALIDATION;
  }

  const raw = readFileSync(absProject, 'utf8');
  const { report: schemaReport, project } = parseAndValidateProjectJson(raw);
  if (!schemaReport.valid || !project) {
    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify(schemaReport, null, 2)}\n`);
    } else {
      for (const err of schemaReport.errors) {
        process.stderr.write(`[${err.code}] ${err.path ?? '/'}: ${err.message}\n`);
      }
    }
    return EXIT_CODES.VALIDATION;
  }

  const packDirs = getPackDirs(args, existsSync(resolve('packs/seed-m1')) ? 'packs/seed-m1' : '');
  let finalReport: ValidationReport = schemaReport;

  if (packDirs.length > 0) {
    const loaded = loadPacks(packDirs);
    if (!loaded.ok) {
      finalReport = {
        valid: false,
        errors: loaded.errors,
        warnings: [],
      };
    } else {
      finalReport = validateProjectSemantics(project, loaded.registry);
    }
  }

  if (jsonFlag) {
    process.stdout.write(`${JSON.stringify(finalReport, null, 2)}\n`);
  } else if (finalReport.valid) {
    process.stdout.write(
      `VALID: ${absProject} (${project.scenes.length} scenes, ${project.profile.width}x${project.profile.height}@${project.profile.fps}fps)\n`,
    );
  } else {
    for (const err of finalReport.errors) {
      process.stderr.write(`[${err.code}] ${err.path ?? '/'}: ${err.message}\n`);
    }
  }

  return finalReport.valid ? EXIT_CODES.OK : EXIT_CODES.VALIDATION;
}
