import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import type { BackendReceipt, RendererBackend } from '@video-ai-engine/contracts';
import {
  detectFfmpegCapabilities,
  encodeFramesToMp4,
  verifyMp4,
  writeSilentWav,
} from '@video-ai-engine/export';

interface SpikeProbeResult {
  readonly backend: BackendReceipt;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly deterministicRepeatMatch: boolean;
  readonly p50CaptureMs: number;
  readonly p95CaptureMs: number;
  readonly firstFrameSha256: string;
  readonly midFrameSha256: string;
  readonly lastFrameSha256: string;
  readonly error?: string;
}

const PIXI_DIST_PATH = resolve(
  import.meta.dirname,
  '../../node_modules/pixi.js/dist/pixi.min.mjs',
);

const HTML_TEMPLATE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PixiJS M0 Spike</title>
  <style>
    html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="stage"></canvas>
  <script type="module">
    import * as PIXI from '/pixi.min.mjs';

    let app = null;
    let bar = null;
    let pulse = null;
    let label = null;
    let sceneW = 1280;
    let sceneH = 720;
    let sceneFrames = 90;

    window.__spikeInit = async (opts) => {
      sceneW = opts.width;
      sceneH = opts.height;
      sceneFrames = opts.totalFrames;
      const canvas = document.getElementById('stage');
      canvas.width = sceneW;
      canvas.height = sceneH;

      app = new PIXI.Application();
      await app.init({
        canvas,
        width: sceneW,
        height: sceneH,
        resolution: 1,
        autoStart: false,
        antialias: true,
        backgroundColor: 0x0f172a,
        preference: opts.preference,
        preserveDrawingBuffer: true,
      });

      const resolvedType = app.renderer.type;
      const isWebGpu = resolvedType === PIXI.RendererType.WEBGPU;
      let adapterName = 'unknown';
      if (isWebGpu) {
        try {
          const gpuAdapter = app.renderer.gpu?.adapter;
          const info = gpuAdapter?.info ?? (await gpuAdapter?.requestAdapterInfo?.());
          if (info) {
            adapterName = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'webgpu-adapter';
          } else {
            adapterName = 'webgpu-adapter-no-info';
          }
        } catch {
          adapterName = 'webgpu-adapter-error';
        }
      } else {
        try {
          const gl = app.renderer.gl;
          const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
          adapterName = dbg
            ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
            : String(gl?.getParameter(gl.RENDERER) ?? 'webgl-renderer');
        } catch {
          adapterName = 'webgl-renderer-error';
        }
      }

      // Deterministic SDR color bars
      const colors = [0xffffff, 0xfacc15, 0x22d3ee, 0x22c55e, 0xd946ef, 0xef4444, 0x3b82f6];
      const barG = new PIXI.Graphics();
      const bw = sceneW / colors.length;
      colors.forEach((c, i) => {
        barG.rect(i * bw, 0, bw, Math.round(sceneH * 0.22)).fill(c);
      });
      app.stage.addChild(barG);

      bar = new PIXI.Graphics();
      bar.roundRect(0, 0, 120, 80, 12).fill(0x38bdf8);
      bar.y = Math.round(sceneH * 0.5);
      app.stage.addChild(bar);

      pulse = new PIXI.Graphics();
      pulse.circle(0, 0, 48).fill(0xf97316);
      pulse.x = Math.round(sceneW * 0.5);
      pulse.y = Math.round(sceneH * 0.78);
      app.stage.addChild(pulse);

      label = new PIXI.Text({
        text: 'FRAME 0000',
        style: {
          fontFamily: 'sans-serif',
          fontSize: 36,
          fill: 0xf8fafc,
          fontWeight: 'bold',
        },
      });
      label.x = Math.round(sceneW * 0.08);
      label.y = Math.round(sceneH * 0.30);
      app.stage.addChild(label);

      await document.fonts.ready;
      app.render();

      return {
        resolvedBackend: isWebGpu ? 'webgpu' : 'webgl',
        adapter: adapterName,
        pixiVersion: PIXI.VERSION,
      };
    };

    window.__spikeCapture = async (frame) => {
      const safeTotal = Math.max(1, sceneFrames - 1);
      const t = Math.min(1, Math.max(0, frame / safeTotal));
      const margin = sceneW * 0.08;
      bar.x = margin + (sceneW - margin * 2 - 120) * t;
      const scale = 0.9 + 0.2 * Math.sin(t * Math.PI * 2);
      pulse.scale.set(scale, scale);
      label.text = 'FRAME ' + String(frame).padStart(4, '0') + ' / ' + String(sceneFrames - 1).padStart(4, '0') + '  Tiếng Việt';

      app.render();
      const canvas = app.canvas;
      return canvas.toDataURL('image/png');
    };
  </script>
</body>
</html>`;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

function sha256(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

function decodeDataUrlPng(dataUrl: string): Buffer {
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) {
    throw new Error(`Unexpected data URL prefix: ${dataUrl.slice(0, 40)}`);
  }
  return Buffer.from(dataUrl.slice(prefix.length), 'base64');
}

async function startSpikeServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const pixiBytes = readFileSync(PIXI_DIST_PATH);
  const server = createServer((req, res) => {
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(HTML_TEMPLATE);
      return;
    }
    if (req.url === '/pixi.min.mjs') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(pixiBytes);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind loopback server');
  }
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) =>
        server.close((err) => (err ? rejectClose(err) : resolveClose())),
      ),
  };
}

async function probeBackend(
  preference: RendererBackend,
  url: string,
  framesDir: string,
  width: number,
  height: number,
  totalFrames: number,
): Promise<SpikeProbeResult> {
  const browser = await chromium.launch({
    headless: true,
  });
  try {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();

    // Block all external network traffic per docs/ARCHITECTURE.md §9
    await page.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(url)) {
        return route.continue();
      }
      return route.abort();
    });

    await page.goto(url, { waitUntil: 'load' });
    const browserVersion = browser.version();

    const initInfo = await page.evaluate(
      async (opts) => {
        const w = window as unknown as {
          __spikeInit: (o: {
            width: number;
            height: number;
            totalFrames: number;
            preference: string;
          }) => Promise<{
            resolvedBackend: 'webgpu' | 'webgl';
            adapter: string;
            pixiVersion: string;
          }>;
        };
        return w.__spikeInit(opts);
      },
      { width, height, totalFrames, preference },
    );

    const timings: number[] = [];
    const hashes: string[] = [];
    mkdirSync(framesDir, { recursive: true });

    for (let f = 0; f < totalFrames; f++) {
      const t0 = performance.now();
      const dataUrl = await page.evaluate(async (frameIdx) => {
        const w = window as unknown as {
          __spikeCapture: (idx: number) => Promise<string>;
        };
        return w.__spikeCapture(frameIdx);
      }, f);
      const png = decodeDataUrlPng(dataUrl);
      const t1 = performance.now();
      timings.push(t1 - t0);
      hashes.push(sha256(png));
      writeFileSync(join(framesDir, `${String(f).padStart(8, '0')}.png`), png);
    }

    // Verify deterministic repeat capture of mid frame after seeking to frame 0
    await page.evaluate(async () => {
      const w = window as unknown as { __spikeCapture: (idx: number) => Promise<string> };
      return w.__spikeCapture(0);
    });
    const midIdx = Math.floor(totalFrames / 2);
    const repeatUrl = await page.evaluate(async (idx) => {
      const w = window as unknown as { __spikeCapture: (f: number) => Promise<string> };
      return w.__spikeCapture(idx);
    }, midIdx);
    const repeatHash = sha256(decodeDataUrlPng(repeatUrl));

    timings.sort((a, b) => a - b);

    return {
      backend: {
        requestedBackend: preference,
        resolvedBackend: initInfo.resolvedBackend,
        adapter: initInfo.adapter,
        browserVersion,
        pixiVersion: initInfo.pixiVersion,
        isFallback: initInfo.resolvedBackend !== preference,
      },
      width,
      height,
      frames: totalFrames,
      deterministicRepeatMatch: repeatHash === hashes[midIdx],
      p50CaptureMs: Number(percentile(timings, 50).toFixed(2)),
      p95CaptureMs: Number(percentile(timings, 95).toFixed(2)),
      firstFrameSha256: hashes[0] ?? '',
      midFrameSha256: hashes[midIdx] ?? '',
      lastFrameSha256: hashes[totalFrames - 1] ?? '',
    };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const outRoot = resolve(import.meta.dirname, '../../../../out/m0-spike');
  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const width = 1280;
  const height = 720;
  const totalFrames = 90;
  const server = await startSpikeServer();

  const results: SpikeProbeResult[] = [];
  const ffmpegCaps = await detectFfmpegCapabilities();
  const encoder = ffmpegCaps.hasVideoToolboxH264 ? 'h264_videotoolbox' : 'libx264';

  try {
    for (const pref of ['webgpu', 'webgl'] as const) {
      const framesDir = join(outRoot, `${pref}-frames`);
      try {
        const r = await probeBackend(pref, server.url, framesDir, width, height, totalFrames);
        results.push(r);
        if (!r.backend.isFallback) {
          const wavPath = join(outRoot, `${pref}-silence.wav`);
          const mp4Path = join(outRoot, `${pref}-spike.mp4`);
          writeSilentWav(wavPath, totalFrames, 30);
          await encodeFramesToMp4({
            framesDir,
            audioWavPath: wavPath,
            outputPath: mp4Path,
            fps: 30,
            width,
            height,
            encoder,
          });
          const probe = await verifyMp4(mp4Path, {
            expectedFrames: totalFrames,
            expectedWidth: width,
            expectedHeight: height,
            expectedFps: 30,
            expectedAudioSampleRate: 48000,
          });
          if (!probe.ok) {
            throw new Error(`FFprobe failed for ${pref}: ${probe.errors.join('; ')}`);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results.push({
          backend: {
            requestedBackend: pref,
            resolvedBackend: pref,
            adapter: 'unavailable',
            browserVersion: 'unknown',
            pixiVersion: '8.24.0',
            isFallback: false,
          },
          width,
          height,
          frames: 0,
          deterministicRepeatMatch: false,
          p50CaptureMs: 0,
          p95CaptureMs: 0,
          firstFrameSha256: '',
          midFrameSha256: '',
          lastFrameSha256: '',
          error: message,
        });
      }
    }
  } finally {
    await server.close();
  }

  const receipt = {
    timestamp: new Date().toISOString(),
    encoder,
    ffmpegVersion: ffmpegCaps.version,
    results,
  };
  const receiptPath = join(outRoot, 'receipt.json');
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exitCode = 1;
});
