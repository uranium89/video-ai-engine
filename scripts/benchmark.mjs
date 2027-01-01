import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

/**
 * Reproducible M5 Benchmark Suite (Issue 029 / BR-M5-003).
 *
 * Measures:
 * - Host environment & toolchain metadata
 * - NFR-07: validate + compileLock timing on 50-scene 15min (27,000 frames) fixture (target <= 2,000 ms)
 * - NFR-02 / NFR-04: evaluateLockedFrame throughput & RSS drift across the 15min timeline
 * - Optional render runs (--runs N, --include-15min) with fresh checkpoint directories
 */
const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const jsonOutIdx = args.indexOf('--json-out');
const jsonOutPath = jsonOutIdx >= 0 ? resolve(args[jsonOutIdx + 1]) : null;
const includeRender = args.includes('--include-render');
const include15MinRender = args.includes('--include-15min');

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function tryExec(bin, binArgs) {
  try {
    return execFileSync(bin, binArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim()
      .split('\n')[0];
  } catch {
    return 'unavailable';
  }
}

function benchmarkRender(fixture, frames) {
  const runs = args.includes('--runs') ? Number(args[args.indexOf('--runs') + 1]) : 3;
  if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('--runs requires a positive integer');
  const output = join(ROOT, 'out');
  mkdirSync(output, { recursive: true });
  const dir = mkdtempSync(join(output, 'render-bench-'));
  const cli = (command, ...params) => execFileSync(process.execPath, [
    join(ROOT, 'apps/cli/dist/index.js'), command, ...params, '--pack', 'packs/starter', '--json',
  ], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const lock = join(dir, 'project.lock.json');
  cli('lock', join(ROOT, 'docs/examples', fixture), '--out', lock, '--provider', 'mock');
  const samples = [];
  for (let run = 0; run < runs; run++) {
    const receipt = JSON.parse(cli('render', lock, '--backend', 'webgl', '--encoder', 'auto',
      '--out', join(dir, 'export-' + run), '--jobs-dir', join(dir, 'jobs-' + run), '--cleanup-frames'));
    if (!receipt.probe.ok || receipt.probe.frameCount !== frames || receipt.chunksReused !== 0) {
      throw new Error('Invalid render benchmark result for ' + fixture);
    }
    samples.push({ ...receipt.renderMetrics, adapter: receipt.backend.adapter, encoder: receipt.encoder });
  }
  const times = samples.map(sample => sample.totalWallMs).sort((a, b) => a - b);
  const medianMs = (times[Math.floor((runs - 1) / 2)] + times[Math.floor(runs / 2)]) / 2;
  return { dir, frames, samples, medianMs };
}

async function main() {
  const { loadPacks } = await import(join(ROOT, 'packages/catalog/dist/index.js'));
  const { validateProjectSchema } = await import(join(ROOT, 'packages/contracts/dist/index.js'));
  const { validateProjectSemantics, compileProjectLock } = await import(join(ROOT, 'packages/compiler/dist/index.js'));
  const { evaluateLockedFrame } = await import(join(ROOT, 'packages/renderer/dist/stage/locked-evaluator.js'));

  const host = {
    timestamp: new Date().toISOString(),
    platform: platform(),
    release: release(),
    arch: arch(),
    cpuModel: cpus()[0]?.model ?? 'unknown',
    cpuCores: cpus().length,
    totalMemoryBytes: totalmem(),
    node: process.version,
    pnpm: tryExec('pnpm', ['--version']),
    ffmpeg: tryExec('ffmpeg', ['-version']),
    ffprobe: tryExec('ffprobe', ['-version']),
    powerState: platform() === 'darwin' ? tryExec('pmset', ['-g', 'batt']) : 'unknown',
  };

  // Load starter pack once (per NFR-07: "after asset manifest loaded")
  const tLoadStart = performance.now();
  const loaded = loadPacks([join(ROOT, 'packs/starter')]);
  const packLoadMs = Number((performance.now() - tLoadStart).toFixed(2));
  if (!loaded.ok) {
    throw new Error(`Failed to load starter pack: ${loaded.errors.map((e) => e.message).join('; ')}`);
  }

  // NFR-07: Validate + compile 15min 50-scene synthetic fixture (3 runs: 1 cold, 2 warm)
  const fixture15Path = join(ROOT, 'docs/examples/fixture-15min.json');
  const fixture15 = JSON.parse(readFileSync(fixture15Path, 'utf8'));

  const compileRunsMs = [];
  let compiledLock = null;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const schemaRes = validateProjectSchema(fixture15);
    if (!schemaRes.valid) {
      throw new Error(`15min fixture schema invalid: ${schemaRes.errors.map((e) => e.message).join('; ')}`);
    }
    const semRes = validateProjectSemantics(fixture15, loaded.registry);
    if (!semRes.valid) {
      throw new Error(`15min fixture semantic invalid: ${semRes.errors.map((e) => e.message).join('; ')}`);
    }
    compiledLock = compileProjectLock(fixture15, loaded.registry, {});
    compileRunsMs.push(Number((performance.now() - t0).toFixed(2)));
  }

  // NFR-02 / NFR-04: Pure frame evaluator sweep across all 27,000 frames (sampled every 30 frames = 900 samples)
  const evalTimesMs = [];
  const rssStart = process.memoryUsage().rss;
  let rssPeak = rssStart;
  const totalFrames = compiledLock.totalFrames;
  const stride = 30;
  for (let f = 0; f < totalFrames; f += stride) {
    const t0 = performance.now();
    evaluateLockedFrame(compiledLock, f);
    evalTimesMs.push(performance.now() - t0);
    if (f % 3000 === 0) {
      const r = process.memoryUsage().rss;
      if (r > rssPeak) rssPeak = r;
    }
  }
  const rssEnd = process.memoryUsage().rss;
  if (rssEnd > rssPeak) rssPeak = rssEnd;

  const report = {
    host,
    packLoadMs,
    nfr07_compile15min: {
      fixture: 'docs/examples/fixture-15min.json',
      scenes: fixture15.scenes.length,
      totalFrames,
      runsMs: compileRunsMs,
      coldMs: compileRunsMs[0],
      warmMedianMs: percentile(compileRunsMs.slice(1), 50),
      targetMs: 2000,
      pass: Math.max(...compileRunsMs) <= 2000,
    },
    nfr02_nfr04_evaluator15min: {
      sampledFrames: evalTimesMs.length,
      stride,
      p50Ms: percentile(evalTimesMs, 50),
      p95Ms: percentile(evalTimesMs, 95),
      rssStartBytes: rssStart,
      rssPeakBytes: rssPeak,
      rssEndBytes: rssEnd,
      rssDeltaBytes: rssEnd - rssStart,
      peakRssBudgetBytes: 6 * 1024 * 1024 * 1024,
      passRssBudget: rssPeak <= 6 * 1024 * 1024 * 1024,
    },
    renderBenchmarks: {
      fixture10s: includeRender || args.includes('--include-10s') ? benchmarkRender('project.json', 300) : 'NOT RUN (pass --include-render to execute browser export)',
      fixture60s: includeRender || args.includes('--include-60s') ? benchmarkRender('fixture-60s.json', 1800) : 'NOT RUN (pass --include-render to execute browser export)',
      fixture15min: include15MinRender
        ? benchmarkRender('fixture-15min.json', 27000)
        : 'NOT RUN (pass --include-15min to execute full 27,000-frame browser export)',
    },
  };

  if (jsonOutPath && existsSync(dirname(jsonOutPath)) === false) {
    mkdirSync(dirname(jsonOutPath), { recursive: true });
  }
  if (jsonOutPath) {
    writeFileSync(jsonOutPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
