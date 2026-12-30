import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT_CODES } from '@video-ai-engine/contracts';

const SAMPLE_PROJECT = {
  schemaVersion: 1,
  id: 'demo-project',
  profile: { width: 1920, height: 1080, fps: 30 },
  seed: 42,
  scenes: [
    {
      id: 'intro',
      durationFrames: 150,
      template: 'title',
      background: 'starter.studio@1.0.0',
      actors: [],
      motions: [],
      expressions: [],
      speech: [],
      camera: {
        preset: 'starter.camera-static@1.0.0',
        startFrame: 0,
        durationFrames: 150,
        from: { center: [960, 540], zoom: 1 },
        to: { center: [960, 540], zoom: 1 },
      },
      transition: { kind: 'cut', durationFrames: 0 },
      content: {
        kind: 'title',
        heading: 'Welcome to Video AI Engine',
        body: 'Edit project.json, lock, preview, and render offline.',
      },
    },
  ],
};

export function runInitCommand(args: readonly string[], jsonFlag: boolean): number {
  const targetDir = args.find((a) => !a.startsWith('-'));
  const force = args.includes('--force');

  if (!targetDir) {
    process.stderr.write('Usage: video init <dir> [--force] [--json]\n');
    return EXIT_CODES.VALIDATION;
  }

  const absDir = resolve(targetDir);
  if (existsSync(absDir) && readdirSync(absDir).length > 0 && !force) {
    process.stderr.write(
      `Directory "${absDir}" is not empty. Pass --force to overwrite scaffold files.\n`,
    );
    return EXIT_CODES.VALIDATION;
  }

  mkdirSync(absDir, { recursive: true });
  const projectPath = join(absDir, 'project.json');
  const readmePath = join(absDir, 'README.md');
  const gitignorePath = join(absDir, '.gitignore');

  writeFileSync(projectPath, `${JSON.stringify(SAMPLE_PROJECT, null, 2)}\n`, 'utf8');
  writeFileSync(
    readmePath,
    [
      '# Demo Video Project',
      '',
      '```bash',
      'video validate project.json --json',
      'video lock project.json --out out/project.lock.json --pack packs/starter --provider mock',
      'video preview out/project.lock.json --pack packs/starter',
      'video render out/project.lock.json --pack packs/starter --out out/export',
      '```',
      '',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(gitignorePath, 'out/\n.jobs/\n.cache/\n', 'utf8');

  if (jsonFlag) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, dir: absDir, projectPath }, null, 2)}\n`,
    );
  } else {
    process.stdout.write(`Initialized project at ${absDir}\n`);
  }
  return EXIT_CODES.OK;
}
