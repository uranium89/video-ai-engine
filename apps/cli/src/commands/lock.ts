import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { loadPacks } from '@video-ai-engine/catalog';
import { compileProjectLock, LockCompilationError } from '@video-ai-engine/compiler';
import {
  EXIT_CODES,
  parseAndValidateProjectJson,
  type FrozenSpeech,
} from '@video-ai-engine/contracts';
import {
  AzureProviderError,
  AzureSpeechProvider,
  FrozenSpeechCache,
  MockSpeechProvider,
  SsmlValidationError,
} from '@video-ai-engine/speech';
import { getFlagValue } from './validate.js';

export async function runLockCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const projectFile = args.find((a) => !a.startsWith('-'));
  if (!projectFile) {
    process.stderr.write(
      'Usage: video lock <project.json> --out <project.lock.json> [--pack <dir>] [--provider mock|azure] [--cache-dir .cache/speech] [--json]\n',
    );
    return EXIT_CODES.VALIDATION;
  }

  const outPath = resolve(getFlagValue(args, '--out') ?? 'out/project.lock.json');
  const packDir = resolve(getFlagValue(args, '--pack') ?? 'packs/starter');
  const providerName = getFlagValue(args, '--provider') ?? 'mock';
  const cacheDir = resolve(getFlagValue(args, '--cache-dir') ?? '.cache/speech');

  if (providerName !== 'mock' && providerName !== 'azure') {
    process.stderr.write(
      `Unsupported provider "${providerName}". Use --provider mock or --provider azure.\n`,
    );
    return EXIT_CODES.PROVIDER_FAILURE;
  }

  const rawJson = readFileSync(resolve(projectFile), 'utf8');
  const { report, project } = parseAndValidateProjectJson(rawJson);
  if (!report.valid || project === null) {
    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      for (const e of report.errors) {
        process.stderr.write(`[${e.code}] ${e.path ?? '/'}: ${e.message}\n`);
      }
    }
    return EXIT_CODES.VALIDATION;
  }

  const loaded = loadPacks([packDir]);
  if (!loaded.ok) {
    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify({ ok: false, errors: loaded.errors }, null, 2)}\n`);
    } else {
      for (const e of loaded.errors) {
        process.stderr.write(`[${e.code}] ${e.path ?? '/'}: ${e.message}\n`);
      }
    }
    return EXIT_CODES.VALIDATION;
  }

  const cache = new FrozenSpeechCache(cacheDir);
  const preparedSpeech: Record<string, FrozenSpeech> = {};
  const controller = new AbortController();

  try {
    const mockProvider = providerName === 'mock' ? new MockSpeechProvider() : undefined;
    const azureProvider =
      providerName === 'azure' ? new AzureSpeechProvider({ maxCharacters: 20_000 }) : undefined;

    for (const scene of project.scenes) {
      for (let i = 0; i < scene.speech.length; i++) {
        const sp = scene.speech[i];
        if (sp === undefined) continue;
        const req = {
          voice: sp.voice,
          locale: sp.locale,
          text: sp.text,
          lipSync: sp.lipSync,
        };
        const entry =
          azureProvider !== undefined
            ? await cache.prepareAzure(req, azureProvider, {
                maxCharacters: 20_000,
                signal: controller.signal,
              })
            : cache.prepareMock(req, mockProvider, {
                maxCharacters: 20_000,
                signal: controller.signal,
              });
        preparedSpeech[`${scene.id}:${i}`] = entry.metadata;
      }
    }
  } catch (err: unknown) {
    if (err instanceof SsmlValidationError) {
      process.stderr.write(`[${err.code}] ${err.message}\n`);
      return err.code === 'VOICE_UNSUPPORTED'
        ? EXIT_CODES.PROVIDER_FAILURE
        : EXIT_CODES.VALIDATION;
    }
    if (err instanceof AzureProviderError) {
      process.stderr.write(`[${err.code}] ${err.message}\n`);
      return err.code === 'MISSING_DEPENDENCY'
        ? EXIT_CODES.MISSING_DEPENDENCY
        : EXIT_CODES.PROVIDER_FAILURE;
    }
    throw err;
  }

  try {
    const lock = compileProjectLock(project, loaded.registry, preparedSpeech);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');

    if (jsonFlag) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: true,
            lockHash: lock.lockHash,
            totalFrames: lock.totalFrames,
            totalSamples: lock.totalSamples,
            outPath,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      process.stdout.write(
        `Locked ${lock.projectId} -> ${outPath} (lockHash=${lock.lockHash}, frames=${lock.totalFrames})\n`,
      );
    }
    return EXIT_CODES.OK;
  } catch (err: unknown) {
    if (err instanceof LockCompilationError) {
      if (jsonFlag) {
        process.stdout.write(`${JSON.stringify(err.report, null, 2)}\n`);
      } else {
        for (const e of err.report.errors) {
          process.stderr.write(`[${e.code}] ${e.path ?? '/'}: ${e.message}\n`);
        }
      }
      return EXIT_CODES.VALIDATION;
    }
    throw err;
  }
}
