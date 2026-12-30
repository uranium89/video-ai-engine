import { existsSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import type { DoctorReport } from '@video-ai-engine/contracts';
import {
  detectFfmpegCapabilities,
  probeFfprobeVersion,
  runBinary,
} from '@video-ai-engine/export';

const MAC_CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];

async function detectPnpm(): Promise<{ readonly available: boolean; readonly version: string | null }> {
  try {
    const res = await runBinary('pnpm', ['-v'], { timeoutMs: 5000 });
    if (res.code !== 0) return { available: false, version: null };
    return { available: true, version: res.stdout.trim() };
  } catch {
    return { available: false, version: null };
  }
}

function detectChrome(): { readonly chromeAppFound: boolean; readonly chromePath: string | null } {
  for (const p of MAC_CHROME_PATHS) {
    if (existsSync(p)) {
      return { chromeAppFound: true, chromePath: p };
    }
  }
  return { chromeAppFound: false, chromePath: null };
}

/**
 * Collect host capability report without ever reading or printing secret values (NFR-09).
 */
export async function runDoctor(): Promise<DoctorReport> {
  const [pnpmInfo, ffmpegInfo, ffprobeInfo] = await Promise.all([
    detectPnpm(),
    detectFfmpegCapabilities(),
    probeFfprobeVersion(),
  ]);
  const cpuList = cpus();

  return {
    timestamp: new Date().toISOString(),
    os: {
      platform: platform(),
      release: release(),
      arch: arch(),
      cpuModel: cpuList[0]?.model ?? 'unknown',
      totalMemoryBytes: totalmem(),
    },
    node: {
      version: process.version,
      arch: process.arch,
    },
    pnpm: pnpmInfo,
    ffmpeg: ffmpegInfo,
    ffprobe: ffprobeInfo,
    browser: detectChrome(),
    credentials: {
      azureSpeechKeyPresent: Boolean(process.env.AZURE_SPEECH_KEY),
      azureSpeechRegionPresent: Boolean(process.env.AZURE_SPEECH_REGION),
    },
  };
}
