import { resolve } from 'node:path';
import {
  EXIT_CODES,
  parseAndValidateProjectJson,
  type SpeechSynthesisReceipt,
} from '@video-ai-engine/contracts';
import {
  AzureProviderError,
  AzureSpeechProvider,
  FrozenSpeechCache,
  MockSpeechProvider,
  SsmlValidationError,
} from '@video-ai-engine/speech';
import { getFlagValue } from './validate.js';

function getAllFlagValues(args: readonly string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag) {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        values.push(next);
      }
    }
  }
  return values;
}

/**
 * CLI command: `video prepare <project.json> --provider mock|azure --max-characters N [--cache-dir .cache/speech] [--allow-voice V] [--json]`
 * Prepares and freezes all speech clips for a project into the content-addressed cache.
 * Enforces total character budget BEFORE calling any speech provider.
 * Traces to BR-M3-001, BR-M3-002, BR-M3-003.
 */
export async function runPrepareCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const projectFile = args.find((a) => !a.startsWith('-'));
  if (!projectFile) {
    process.stderr.write(
      'Usage: video prepare <project.json> --provider mock|azure [--max-characters N] [--cache-dir .cache/speech] [--allow-voice V] [--json]\n',
    );
    return EXIT_CODES.VALIDATION;
  }

  const providerName = getFlagValue(args, '--provider') ?? 'mock';
  if (providerName !== 'mock' && providerName !== 'azure') {
    process.stderr.write(
      `Unsupported provider "${providerName}". Use --provider mock or --provider azure.\n`,
    );
    return EXIT_CODES.PROVIDER_FAILURE;
  }

  const maxCharsRaw = getFlagValue(args, '--max-characters');
  const maxCharacters = maxCharsRaw !== undefined ? Number(maxCharsRaw) : 20_000;
  if (!Number.isSafeInteger(maxCharacters) || maxCharacters <= 0) {
    process.stderr.write(
      `Invalid --max-characters "${maxCharsRaw ?? ''}". Expected a positive integer.\n`,
    );
    return EXIT_CODES.VALIDATION;
  }

  const cacheDir = resolve(getFlagValue(args, '--cache-dir') ?? '.cache/speech');
  const allowedVoices = getAllFlagValues(args, '--allow-voice');
  const ssmlOptions = allowedVoices.length > 0 ? { allowedVoices } : undefined;

  const { readFileSync } = await import('node:fs');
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

  // Enforce total project character budget before invoking any provider.
  let totalCharacters = 0;
  for (const scene of project.scenes) {
    for (const sp of scene.speech) {
      totalCharacters += sp.text.length;
    }
  }
  if (totalCharacters > maxCharacters) {
    const msg = `Total project speech text (${totalCharacters} chars) exceeds --max-characters budget (${maxCharacters}).`;
    if (jsonFlag) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, code: 'RESOURCE_LIMIT', message: msg }, null, 2)}\n`,
      );
    } else {
      process.stderr.write(`[RESOURCE_LIMIT] ${msg}\n`);
    }
    return EXIT_CODES.VALIDATION;
  }

  const cache = new FrozenSpeechCache(cacheDir);
  const controller = new AbortController();
  const entries: {
    readonly key: string;
    readonly sceneId: string;
    readonly index: number;
    readonly cacheKey: string;
    readonly cacheHit: boolean;
    readonly sampleCount: number;
    readonly wordCount: number;
    readonly visemeCount: number;
    readonly degradedLipSync: boolean;
    readonly receipt?: SpeechSynthesisReceipt;
  }[] = [];

  try {
    const mockProvider = providerName === 'mock' ? new MockSpeechProvider() : undefined;
    const azureProvider =
      providerName === 'azure'
        ? new AzureSpeechProvider({
            maxCharacters,
            ...(ssmlOptions !== undefined ? { ssmlOptions } : {}),
          })
        : undefined;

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
        const prepared =
          azureProvider !== undefined
            ? await cache.prepareAzure(req, azureProvider, {
                maxCharacters,
                signal: controller.signal,
                ...(ssmlOptions !== undefined ? { ssmlOptions } : {}),
              })
            : cache.prepareMock(req, mockProvider, {
                maxCharacters,
                signal: controller.signal,
              });

        const degradedLipSync = !sp.lipSync && prepared.metadata.visemes.length === 0;
        entries.push({
          key: `${scene.id}:${i}`,
          sceneId: scene.id,
          index: i,
          cacheKey: prepared.key,
          cacheHit: prepared.cacheHit,
          sampleCount: prepared.metadata.sampleCount,
          wordCount: prepared.metadata.words.length,
          visemeCount: prepared.metadata.visemes.length,
          degradedLipSync,
          ...(prepared.receipt !== undefined ? { receipt: prepared.receipt } : {}),
        });
      }
    }
  } catch (err: unknown) {
    if (err instanceof SsmlValidationError) {
      if (jsonFlag) {
        process.stdout.write(
          `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
        );
      } else {
        process.stderr.write(`[${err.code}] ${err.message}\n`);
      }
      return err.code === 'VOICE_UNSUPPORTED'
        ? EXIT_CODES.PROVIDER_FAILURE
        : EXIT_CODES.VALIDATION;
    }
    if (err instanceof AzureProviderError) {
      if (jsonFlag) {
        process.stdout.write(
          `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
        );
      } else {
        process.stderr.write(`[${err.code}] ${err.message}\n`);
      }
      return err.code === 'MISSING_DEPENDENCY'
        ? EXIT_CODES.MISSING_DEPENDENCY
        : EXIT_CODES.PROVIDER_FAILURE;
    }
    throw err;
  }

  const cacheHits = entries.filter((e) => e.cacheHit).length;
  const warnings = entries
    .filter((e) => e.degradedLipSync)
    .map((e) => ({
      code: 'VISEME_MISSING',
      sceneId: e.sceneId,
      message: `Speech clip "${e.key}" has no viseme metadata (lipSync=false degraded mode).`,
    }));

  if (jsonFlag) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          provider: providerName,
          cacheDir,
          totalClips: entries.length,
          cacheHits,
          totalCharacters,
          warnings,
          entries,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(
      `Prepared ${entries.length} speech clip(s) via ${providerName} (${cacheHits} cache hit(s), ${totalCharacters} chars) -> ${cacheDir}\n`,
    );
    for (const w of warnings) {
      process.stderr.write(`[${w.code}] ${w.message}\n`);
    }
  }

  return EXIT_CODES.OK;
}
