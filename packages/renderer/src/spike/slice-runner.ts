import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import type { BackendReceipt, RendererBackend } from '@video-ai-engine/contracts';
import {
  evaluateStageFrame,
  type StageFrameState,
  type StageRenderPlan,
} from '../stage/evaluator.js';

export interface SliceRenderOptions {
  readonly plan: StageRenderPlan;
  readonly assetFiles: Readonly<Record<string, string>>; // assetRef -> absolute local file path
  readonly framesDir: string;
  readonly requestedBackend: RendererBackend;
  readonly allowFallback?: boolean;
}

export interface SliceRenderResult {
  readonly backend: BackendReceipt;
  readonly framesRendered: number;
  readonly p50CaptureMs: number;
  readonly p95CaptureMs: number;
  readonly totalWallMs: number;
}

const PIXI_DIST_PATH = resolve(
  import.meta.dirname,
  '../../node_modules/pixi.js/dist/pixi.min.mjs',
);

const STAGE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PixiJS M1 Stage Renderer</title>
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
    let textures = new Map();
    let stageW = 1920;
    let stageH = 1080;
    let prevLayer = null;
    let currLayer = null;

    function buildSceneContainer(sceneState) {
      const root = new PIXI.Container();

      // Layer 1: background
      const bgLayer = new PIXI.Container();
      const bgTex = textures.get(sceneState.backgroundRef);
      if (bgTex) {
        const bgSprite = new PIXI.Sprite(bgTex);
        bgSprite.width = stageW;
        bgSprite.height = stageH;
        bgLayer.addChild(bgSprite);
      } else {
        const bgRect = new PIXI.Graphics();
        bgRect.rect(0, 0, stageW, stageH).fill(0x0f172a);
        bgLayer.addChild(bgRect);
      }
      root.addChild(bgLayer);

      // Layer 2: world (actors + chart bars)
      const worldLayer = new PIXI.Container();
      for (const actor of sceneState.actors) {
        const tex = textures.get(actor.assetRef);
        if (tex) {
          const sp = new PIXI.Sprite(tex);
          sp.anchor.set(0.5, 1.0);
          sp.x = actor.x;
          sp.y = actor.y;
          sp.scale.set(actor.scale);
          worldLayer.addChild(sp);
        }
      }

      if (sceneState.chartBars && sceneState.chartBars.length > 0) {
        const safeMarginX = Math.round(stageW * 0.05);
        const safeMarginY = Math.round(stageH * 0.05);
        const axisX = safeMarginX + 120;
        const axisTop = safeMarginY + 180;
        const axisBottom = stageH - safeMarginY - 170;
        const axisRight = stageW - safeMarginX - 60;

        const axes = new PIXI.Graphics();
        axes.moveTo(axisX, axisTop).lineTo(axisX, axisBottom).lineTo(axisRight, axisBottom)
          .stroke({ width: 3, color: 0x94a3b8 });
        worldLayer.addChild(axes);

        sceneState.chartBars.forEach((bar, idx) => {
          const g = new PIXI.Graphics();
          const color = idx % 2 === 0 ? 0x38bdf8 : 0x22c55e;
          g.roundRect(bar.x, bar.y, bar.width, Math.max(0, bar.height), 8).fill(color);
          worldLayer.addChild(g);

          const valText = new PIXI.Text({
            text: String(bar.value) + (sceneState.chartUnit ? ' ' + sceneState.chartUnit : ''),
            style: {
              fontFamily: 'system-ui, -apple-system, sans-serif',
              fontSize: 30,
              fontWeight: '700',
              fill: 0xf8fafc,
            },
          });
          valText.anchor.set(0.5, 1);
          valText.x = bar.x + bar.width / 2;
          valText.y = bar.y - 12;
          worldLayer.addChild(valText);

          const lblText = new PIXI.Text({
            text: bar.label,
            style: {
              fontFamily: 'system-ui, -apple-system, sans-serif',
              fontSize: 32,
              fontWeight: '600',
              fill: 0xcbd5e1,
            },
          });
          lblText.anchor.set(0.5, 0);
          lblText.x = bar.x + bar.width / 2;
          lblText.y = axisBottom + 18;
          worldLayer.addChild(lblText);
        });

        if (sceneState.chartYLabel) {
          const yText = new PIXI.Text({
            text: sceneState.chartYLabel + (sceneState.chartUnit ? ' (' + sceneState.chartUnit + ')' : ''),
            style: {
              fontFamily: 'system-ui, -apple-system, sans-serif',
              fontSize: 26,
              fill: 0x94a3b8,
            },
          });
          yText.x = safeMarginX;
          yText.y = axisTop - 44;
          worldLayer.addChild(yText);
        }
      }
      root.addChild(worldLayer);

      // Layer 3: overlay (safe-area text + caption)
      const overlayLayer = new PIXI.Container();
      const marginX = Math.round(stageW * 0.05);
      const marginY = Math.round(stageH * 0.05);

      if (sceneState.template === 'presenter') {
        const panelX = Math.round(stageW * 0.44);
        const panelY = Math.round(stageH * 0.24);
        const panelW = stageW - panelX - marginX;
        const panelH = 340;
        const card = new PIXI.Graphics();
        card.roundRect(panelX, panelY, panelW, panelH, 20).fill({ color: 0x0f172a, alpha: 0.72 })
          .stroke({ width: 2, color: 0x334155 });
        overlayLayer.addChild(card);

        const heading = new PIXI.Text({
          text: sceneState.heading,
          style: {
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: 64,
            fontWeight: '700',
            fill: 0xf8fafc,
            wordWrap: true,
            wordWrapWidth: panelW - 80,
          },
        });
        heading.x = panelX + 40;
        heading.y = panelY + 48;
        overlayLayer.addChild(heading);

        if (sceneState.body) {
          const body = new PIXI.Text({
            text: sceneState.body,
            style: {
              fontFamily: 'system-ui, -apple-system, sans-serif',
              fontSize: 34,
              fill: 0xcbd5e1,
              wordWrap: true,
              wordWrapWidth: panelW - 80,
            },
          });
          body.x = panelX + 40;
          body.y = panelY + 168;
          overlayLayer.addChild(body);
        }
      } else {
        const heading = new PIXI.Text({
          text: sceneState.heading,
          style: {
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: 58,
            fontWeight: '700',
            fill: 0xf8fafc,
          },
        });
        heading.x = marginX;
        heading.y = marginY;
        overlayLayer.addChild(heading);
      }

      if (sceneState.caption) {
        const capW = Math.round(stageW * 0.76);
        const capH = 82;
        const capX = Math.round((stageW - capW) / 2);
        const capY = stageH - marginY - capH;
        const bg = new PIXI.Graphics();
        bg.roundRect(capX, capY, capW, capH, 14).fill({ color: 0x020617, alpha: 0.84 })
          .stroke({ width: 1.5, color: 0x475569 });
        overlayLayer.addChild(bg);

        const capText = new PIXI.Text({
          text: sceneState.caption,
          style: {
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: 34,
            fontWeight: '600',
            fill: 0xf8fafc,
          },
        });
        capText.anchor.set(0.5, 0.5);
        capText.x = stageW / 2;
        capText.y = capY + capH / 2;
        overlayLayer.addChild(capText);
      }

      root.addChild(overlayLayer);
      return root;
    }

    window.__m1Init = async (opts) => {
      stageW = opts.width;
      stageH = opts.height;
      const canvas = document.getElementById('stage');
      canvas.width = stageW;
      canvas.height = stageH;

      app = new PIXI.Application();
      await app.init({
        canvas,
        width: stageW,
        height: stageH,
        resolution: 1,
        autoStart: false,
        antialias: true,
        backgroundColor: 0x020617,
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
          adapterName = info
            ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'webgpu-adapter'
            : 'webgpu-adapter-no-info';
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

      // Deterministic font readiness check (no external fonts downloaded in M1).
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      // Preload all local textures via verified localhost asset map.
      textures.clear();
      for (const item of opts.assets) {
        const tex = await PIXI.Assets.load(item.url);
        textures.set(item.ref, tex);
      }

      prevLayer = new PIXI.Container();
      currLayer = new PIXI.Container();
      app.stage.addChild(prevLayer);
      app.stage.addChild(currLayer);

      return {
        resolvedBackend: isWebGpu ? 'webgpu' : 'webgl',
        adapter: adapterName,
        pixiVersion: PIXI.VERSION,
      };
    };

    window.__m1RenderAndCapture = (state) => {
      prevLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      currLayer.removeChildren().forEach((c) => c.destroy({ children: true }));

      if (state.previous) {
        prevLayer.addChild(buildSceneContainer(state.previous));
        prevLayer.alpha = 1;
        currLayer.alpha = state.transitionAlpha;
      } else {
        prevLayer.alpha = 0;
        currLayer.alpha = 1;
      }

      currLayer.addChild(buildSceneContainer(state.current));
      app.renderer.render(app.stage);
      const dataUrl = app.canvas.toDataURL('image/png');
      return dataUrl.slice('data:image/png;base64,'.length);
    };
  </script>
</body>
</html>`;

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(2));
}

/**
 * Renders a compiled M1 vertical slice into numbered %08d.png frames via Playwright + Pixi v8.
 * Blocks all non-local network traffic and rejects implicit backend fallback unless allowFallback=true.
 * Traces to BR-M1-006 and BR-M1-008.
 */
export async function renderSliceFrames(opts: SliceRenderOptions): Promise<SliceRenderResult> {
  const startWall = performance.now();
  mkdirSync(opts.framesDir, { recursive: true });

  const pixiBytes = readFileSync(PIXI_DIST_PATH);
  const assetKeyToBytes = new Map<string, Buffer>();
  const assetManifest: Array<{ ref: string; url: string }> = [];
  let idx = 0;
  for (const [ref, filePath] of Object.entries(opts.assetFiles)) {
    const route = `/assets/${idx}.png`;
    idx++;
    assetKeyToBytes.set(route, readFileSync(filePath));
    assetManifest.push({ ref, url: route });
  }

  const server = createServer((req, res) => {
    const reqUrl = req.url ?? '/';
    if (reqUrl === '/' || reqUrl === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(STAGE_HTML);
      return;
    }
    if (reqUrl === '/pixi.min.mjs') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(pixiBytes);
      return;
    }
    const assetBytes = assetKeyToBytes.get(reqUrl);
    if (assetBytes !== undefined) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(assetBytes);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind local stage asset server');
  }
  const origin = `http://127.0.0.1:${address.port}`;

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: opts.plan.profile.width, height: opts.plan.profile.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // Enforce offline boundary: block every request outside the exact local server origin.
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin) || url.startsWith('data:')) {
        return route.continue();
      }
      return route.abort('blockedbyclient');
    });

    await page.goto(origin, { waitUntil: 'load' });
    const initInfo = await page.evaluate(
      async (params) => {
        const win = window as unknown as {
          __m1Init: (p: typeof params) => Promise<{
            resolvedBackend: 'webgpu' | 'webgl';
            adapter: string;
            pixiVersion: string;
          }>;
        };
        return win.__m1Init(params);
      },
      {
        width: opts.plan.profile.width,
        height: opts.plan.profile.height,
        preference: opts.requestedBackend,
        assets: assetManifest,
      },
    );

    const isFallback = initInfo.resolvedBackend !== opts.requestedBackend;
    const receipt: BackendReceipt = {
      requestedBackend: opts.requestedBackend,
      resolvedBackend: initInfo.resolvedBackend,
      adapter: initInfo.adapter,
      browserVersion: browser.version(),
      pixiVersion: initInfo.pixiVersion,
      isFallback,
    };

    if (isFallback && !opts.allowFallback) {
      throw new Error(
        `BACKEND_UNAVAILABLE: requested "${opts.requestedBackend}" but resolved "${initInfo.resolvedBackend}" (${initInfo.adapter}). Pass --allow-fallback to opt in explicitly.`,
      );
    }

    const captureTimes: number[] = [];
    for (let f = 0; f < opts.plan.totalFrames; f++) {
      const state: StageFrameState = evaluateStageFrame(opts.plan, f);
      const t0 = performance.now();
      const b64 = await page.evaluate((frameState) => {
        const win = window as unknown as {
          __m1RenderAndCapture: (s: StageFrameState) => string;
        };
        return win.__m1RenderAndCapture(frameState);
      }, state);
      const pngBytes = Buffer.from(b64, 'base64');
      const fileName = `${String(f).padStart(8, '0')}.png`;
      writeFileSync(join(opts.framesDir, fileName), pngBytes);
      captureTimes.push(performance.now() - t0);
    }

    return {
      backend: receipt,
      framesRendered: opts.plan.totalFrames,
      p50CaptureMs: percentile(captureTimes, 50),
      p95CaptureMs: percentile(captureTimes, 95),
      totalWallMs: Number((performance.now() - startWall).toFixed(2)),
    };
  } finally {
    await browser.close();
    server.close();
  }
}
