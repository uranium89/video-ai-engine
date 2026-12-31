import { resolve } from 'node:path';
import { buildPack } from '@video-ai-engine/asset-builder';
import { EXIT_CODES } from '@video-ai-engine/contracts';
import { loadPacks, type AssetKind } from '@video-ai-engine/catalog';
import { getFlagValue, getPackDirs } from './validate.js';

export function runAssetsCommand(args: readonly string[], jsonFlag: boolean): number {
  const sub = args[0];

  if (sub === 'build') {
    const targetDir = args.slice(1).find((a) => !a.startsWith('-')) ?? getFlagValue(args, '--pack');
    if (!targetDir) {
      process.stderr.write('Usage: video assets build <pack-dir> [--json]\n');
      return EXIT_CODES.VALIDATION;
    }
    try {
      const result = buildPack(resolve(targetDir));
      if (jsonFlag) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Built ${result.packId}@${result.packVersion} (${result.assetCount} assets, catalogHash=${result.catalogHash})\n`,
        );
      }
      return EXIT_CODES.OK;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (jsonFlag) {
        process.stdout.write(`${JSON.stringify({ ok: false, error: message }, null, 2)}\n`);
      } else {
        process.stderr.write(`Asset build failed: ${message}\n`);
      }
      return EXIT_CODES.VALIDATION;
    }
  }

  const loaded = loadPacks(getPackDirs(args, 'packs/seed-m1'));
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

  if (sub === 'list') {
    const kind = getFlagValue(args, '--kind') as AssetKind | undefined;
    const tag = getFlagValue(args, '--tag');
    const styleFamily = getFlagValue(args, '--style-family');
    const items = loaded.registry.list({
      ...(kind !== undefined ? { kind } : {}),
      ...(tag !== undefined ? { tag } : {}),
      ...(styleFamily !== undefined ? { styleFamily } : {}),
    });

    if (jsonFlag) {
      process.stdout.write(
        `${JSON.stringify(
          items.map((item) => ({
            ref: item.ref,
            kind: item.asset.kind,
            styleFamily: item.asset.styleFamily,
            tags: item.asset.tags,
            skeleton: item.asset.skeleton ?? null,
            bounds: item.asset.bounds ?? null,
            ...(item.asset.thumbnail ? { thumbnail: item.asset.thumbnail } : {}),
            commercialVideo: item.rights.commercialVideo,
            sha256: item.sha256 ?? null,
          })),
          null,
          2,
        )}\n`,
      );
    } else {
      for (const item of items) {
        process.stdout.write(
          `${item.ref}  [${item.asset.kind}]  tags=${item.asset.tags.join(',')}\n`,
        );
      }
    }
    return EXIT_CODES.OK;
  }

  if (sub === 'inspect') {
    const ref = args.slice(1).find((a) => !a.startsWith('-'));
    if (!ref) {
      process.stderr.write('Usage: video assets inspect <ref> [--pack <dir>] [--json]\n');
      return EXIT_CODES.VALIDATION;
    }
    const entry = loaded.registry.inspect(ref);
    if (!entry) {
      process.stderr.write(`Asset not found: ${ref}\n`);
      return EXIT_CODES.VALIDATION;
    }
    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify(entry, null, 2)}\n`);
    } else {
      process.stdout.write(
        [
          `Ref:       ${entry.ref}`,
          `Kind:      ${entry.asset.kind}`,
          `Style:     ${entry.asset.styleFamily}`,
          `Tags:      ${entry.asset.tags.join(', ')}`,
          `Skeleton:  ${entry.asset.skeleton ?? 'none'}`,
          `Rights:    ${entry.rights.id} (commercialVideo=${String(entry.rights.commercialVideo)})`,
          `SHA-256:   ${entry.sha256 ?? 'n/a'}`,
        ].join('\n') + '\n',
      );
    }
    return EXIT_CODES.OK;
  }

  process.stderr.write('Usage: video assets <list|inspect> [--pack <dir>] [--json]\n');
  return EXIT_CODES.VALIDATION;
}
