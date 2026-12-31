import { EXIT_CODES } from '@video-ai-engine/contracts';
import { runAssetsCommand } from './commands/assets.js';
import { runCancelCommand } from './commands/cancel.js';
import { runDoctor } from './commands/doctor.js';
import { runInitCommand } from './commands/init.js';
import { runLockCommand } from './commands/lock.js';
import { runPrepareCommand } from './commands/prepare.js';
import { runPreviewCommand } from './commands/preview.js';
import { runRenderCommand } from './commands/render.js';
import { runRenderSliceCommand } from './commands/render-slice.js';
import { runResumeCommand } from './commands/resume.js';
import { runValidateCommand } from './commands/validate.js';

function formatHumanDoctor(report: Awaited<ReturnType<typeof runDoctor>>): string {
  const memGb = (report.os.totalMemoryBytes / 1024 ** 3).toFixed(1);
  return [
    'PixiJS AI Video Engine — Doctor',
    `  OS:        ${report.os.platform} ${report.os.release} (${report.os.arch})`,
    `  CPU/RAM:   ${report.os.cpuModel} / ${memGb} GiB`,
    `  Node:      ${report.node.version} (${report.node.arch})`,
    `  pnpm:      ${report.pnpm.available ? report.pnpm.version : 'MISSING'}`,
    `  FFmpeg:    ${report.ffmpeg.available ? report.ffmpeg.version : 'MISSING'}`,
    `  Encoders:  ${report.ffmpeg.encoders.join(', ') || 'none'}`,
    `  FFprobe:   ${report.ffprobe.available ? report.ffprobe.version : 'MISSING'}`,
    `  Chrome:    ${report.browser.chromeAppFound ? report.browser.chromePath : 'not found'}`,
    `  Azure Key: ${report.credentials.azureSpeechKeyPresent ? 'set (redacted)' : 'not set'}`,
    `  Azure Reg: ${report.credentials.azureSpeechRegionPresent ? 'set (redacted)' : 'not set'}`,
  ].join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];
  const jsonFlag = args.includes('--json');
  if (args.some((arg, i) => arg === '--pack' && (!args[i + 1]?.trim() || args[i + 1]?.startsWith('--')))) {
    process.stderr.write('Supply a directory after each --pack flag.\n');
    process.exitCode = EXIT_CODES.VALIDATION;
    return;
  }

  if (command === 'doctor') {
    const report = await runDoctor();
    if (jsonFlag) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHumanDoctor(report)}\n`);
    }
    const missingCore = !report.ffmpeg.available || !report.ffprobe.available;
    process.exitCode = missingCore ? EXIT_CODES.MISSING_DEPENDENCY : EXIT_CODES.OK;
    return;
  }

  if (command === 'validate') {
    process.exitCode = runValidateCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'assets') {
    process.exitCode = runAssetsCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'prepare') {
    process.exitCode = await runPrepareCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'lock') {
    process.exitCode = await runLockCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'init') {
    process.exitCode = runInitCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'preview') {
    process.exitCode = await runPreviewCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'render') {
    process.exitCode = await runRenderCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'resume') {
    process.exitCode = await runResumeCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'cancel') {
    process.exitCode = runCancelCommand(args.slice(1), jsonFlag);
    return;
  }

  if (command === 'render-slice') {
    process.exitCode = await runRenderSliceCommand(args.slice(1), jsonFlag);
    return;
  }

  process.stderr.write(
    `Unknown command: ${command ?? '(none)'}. Available commands: doctor, init, assets, validate, prepare, lock, preview, render, resume, cancel, render-slice\n`,
  );
  process.exitCode = EXIT_CODES.VALIDATION;
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${JSON.stringify({ code: 'RESOURCE_LIMIT', message })}\n`);
  process.exitCode = EXIT_CODES.RENDER_FAILURE;
});
