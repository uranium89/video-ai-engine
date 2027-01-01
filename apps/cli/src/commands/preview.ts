import { EXIT_CODES } from '@video-ai-engine/contracts';
import { startPreviewServer } from '@video-ai-engine/renderer/preview/server.js';
import { loadAndVerifyLock, loadOfflineAudioAndSrt } from './job-runner.js';
import { getFlagValue, getPackDirs } from './validate.js';

export async function runPreviewCommand(
  args: readonly string[],
  jsonFlag: boolean,
): Promise<number> {
  const lockPath = args.find((a) => !a.startsWith('-'));
  if (!lockPath) {
    process.stderr.write(
      'Usage: video preview <project.lock.json> [--pack <dir>] [--cache-dir <dir>] [--port <n>] [--json]\n',
    );
    return EXIT_CODES.VALIDATION;
  }

  const packDirs = getPackDirs(args);
  const portRaw = getFlagValue(args, '--port');
  const port = portRaw !== undefined ? Number(portRaw) : 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`Invalid --port "${portRaw ?? ''}".\n`);
    return EXIT_CODES.VALIDATION;
  }

  const verified = loadAndVerifyLock(lockPath, packDirs);
  if (!verified.ok) {
    process.stderr.write(
      `${JSON.stringify({ code: verified.code, message: verified.message })}\n`,
    );
    return verified.exitCode;
  }

  const handle = await startPreviewServer({
    lock: verified.lock,
    ...(verified.lock.audio?.length ? {
      wav: loadOfflineAudioAndSrt(verified.lock, getFlagValue(args, '--cache-dir') ?? '.cache/speech',
        verified.audioFiles).wav,
    } : {}),
    assetFiles: verified.assetFiles,
    skins: verified.skins,
    port,
  });

  if (jsonFlag) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, url: handle.url, port: handle.port }, null, 2)}\n`,
    );
  } else {
    process.stdout.write(
      `Offline preview ready (loopback only, token-locked):\n  ${handle.url}\nPress Ctrl+C to stop.\n`,
    );
  }

  await new Promise<void>((resolveStop) => {
    const shutdown = (): void => {
      void handle.close().then(resolveStop);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  return EXIT_CODES.OK;
}
