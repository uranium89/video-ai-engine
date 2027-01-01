import { dragonModules, dragonFactoryImport } from './dragon-modules.js';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { BackendReceipt, Frame, ProjectLock, RendererBackend } from '@video-ai-engine/contracts';
import type { CutoutSkins } from '@video-ai-engine/rig';
import { checkCutoutResources } from '../stage/cutout.js';
import { evaluateLockedFrame, type LockedFrameState } from '../stage/locked-evaluator.js';
import { SHARED_PIXI_STAGE_HELPERS } from '../stage/pixi-stage-script.js';

export type RenderWorkerErrorCode =
  | 'BACKEND_UNAVAILABLE'
  | 'CONTEXT_LOST'
  | 'CANCELED'
  | 'RENDER_FAILURE';

export class RenderWorkerError extends Error {
  readonly code: RenderWorkerErrorCode;
  constructor(code: RenderWorkerErrorCode, message: string) {
    super(message);
    this.name = 'RenderWorkerError';
    this.code = code;
  }
}

export interface RenderWorkerOpenOptions {
  readonly lock: ProjectLock;
  readonly assetFiles: Readonly<Record<string, string>>;
  readonly skins?: CutoutSkins;
  readonly requestedBackend: RendererBackend;
  readonly allowFallback?: boolean;
  readonly maxPendingFrames?: number;
}

const PIXI_DIST_PATH = resolve(
  import.meta.dirname,
  '../../node_modules/pixi.js/dist/pixi.min.mjs',
);

const WORKER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PixiJS M4 Render Worker</title>
  <style>
    html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="stage"></canvas>
  <script type="module">
    import * as PIXI from '/pixi.min.mjs';
    RUNTIME_FACTORY
    ${SHARED_PIXI_STAGE_HELPERS}

    let app = null;
    let prevLayer = null;
    let currLayer = null;
    let textures = new Map();
    let assetUrlMap = new Map();
    let contextLostReason = null;

    async function syncTextures(neededRefs) {
      const keep = new Set(neededRefs);
      for (const ref of textures.keys()) {
        if (!keep.has(ref)) {
          await PIXI.Assets.unload(assetUrlMap.get(ref));
          textures.delete(ref);
        }
      }
      for (const ref of neededRefs) {
        if (textures.has(ref)) continue;
        const url = assetUrlMap.get(ref);
        if (!url) continue;
        const tex = await PIXI.Assets.load(url);
        textures.set(ref, tex);
      }
    }

    window.__m4Init = async (opts) => {
      contextLostReason = null;
      assetUrlMap.clear();
      for (const item of opts.assets) {
        assetUrlMap.set(item.ref, item.url);
      }

      const canvas = document.getElementById('stage');
      canvas.width = opts.width;
      canvas.height = opts.height;
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        contextLostReason = 'webglcontextlost';
      });

      app = new PIXI.Application();
      await app.init({
        canvas,
        width: opts.width,
        height: opts.height,
        resolution: 1,
        autoStart: false,
        antialias: true,
        backgroundColor: 0x020617,
        preference: opts.preference,
        preserveDrawingBuffer: true,
      });

      const isWebGpu = app.renderer.type === PIXI.RendererType.WEBGPU;
      let adapterName = 'unknown';
      if (isWebGpu) {
        try {
          const gpuDevice = app.renderer.gpu?.device;
          if (gpuDevice && gpuDevice.lost) {
            gpuDevice.lost.then((info) => {
              contextLostReason = 'webgpu-device-lost:' + (info?.reason ?? 'unknown');
            });
          }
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

      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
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

    window.__m4ContextLoss = () => contextLostReason;
    window.__m4CaptureFrame = async (state, neededRefs) => {
      if (contextLostReason) {
        return { error: contextLostReason };
      }
      await syncTextures(neededRefs);
      if (contextLostReason) {
        return { error: contextLostReason };
      }
      renderLockedFrameToStage(PIXI, app, prevLayer, currLayer, state, textures, true);
      if (contextLostReason) {
        return { error: contextLostReason };
      }
      const dataUrl = app.canvas.toDataURL('image/png');
      return { pngBase64: dataUrl.slice('data:image/png;base64,'.length) };
    };

    window.__m4Dispose = () => {
      for (const tex of textures.values()) {
        try { tex.destroy(true); } catch {}
      }
      textures.clear();
      if (app) {
        try { app.destroy(true, { children: true, texture: false }); } catch {}
        app = null;
      }
    };
  </script>
</body>
</html>`;

/**
 * Persistent bounded PixiJS v8 + Playwright render worker (BR-M4-004).
 * Enforces offline loopback asset serving, random token isolation, bounded pending queue (<=2),
 * active+next scene texture lifecycle, context-loss detection, and AbortSignal cancellation.
 */
export class PixiRenderWorker {
  private server: Server | null = null;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private lock: ProjectLock | null = null;
  private skins: CutoutSkins = {};
  private receipt: BackendReceipt | null = null;
  private lastCapture?: { key: string; png: Buffer };
  private pendingCount = 0;
  private maxPendingFrames = 2;

  async open(opts: RenderWorkerOpenOptions): Promise<BackendReceipt> {
    checkCutoutResources(opts.lock, opts.assetFiles, opts.skins);
    this.lock = opts.lock;
    this.skins = opts.skins ?? {};
    this.maxPendingFrames = Math.max(1, Math.min(2, opts.maxPendingFrames ?? 2));

    const token = randomBytes(24).toString('hex');
    const modules = dragonModules(token, opts.skins);
    const pixiBytes = readFileSync(PIXI_DIST_PATH);
    const routeToBytes = new Map<string, Buffer>();
    const assetManifest: Array<{ ref: string; url: string }> = [];
    let idx = 0;
    for (const [ref, filePath] of Object.entries(opts.assetFiles)) {
      const route = `/assets/${idx}.png`;
      idx++;
      routeToBytes.set(route, readFileSync(filePath));
      assetManifest.push({ ref, url: `${route}?token=${token}` });
    }

    const server = createServer((req, res) => {
      const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
      const reqToken = parsed.searchParams.get('token') ?? req.headers['x-worker-token'];
      if (reqToken !== token) {
        res.writeHead(401, { 'content-type': 'text/plain' });
        res.end('Unauthorized');
        return;
      }
      if (parsed.pathname === '/' || parsed.pathname === '/index.html') {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy':
            "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        });
        res.end(
          WORKER_HTML.replace('RUNTIME_FACTORY', dragonFactoryImport(token, modules)).replace('/pixi.min.mjs', `/pixi.min.mjs?token=${token}`),
        );
        return;
      }
      const moduleSource = modules.get(parsed.pathname);
      if (moduleSource !== undefined) {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        res.end(moduleSource);
        return;
      }
      if (parsed.pathname === '/pixi.min.mjs') {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        res.end(pixiBytes);
        return;
      }
      const assetBytes = routeToBytes.get(parsed.pathname);
      if (assetBytes !== undefined) {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(assetBytes);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new RenderWorkerError('RENDER_FAILURE', 'Failed to bind loopback render worker server');
    }
    this.server = server;
    const origin = `http://127.0.0.1:${addr.port}`;

    const metal = process.platform === 'darwin' && opts.requestedBackend === 'webgl' &&
      process.env.VIDEO_RENDER_LEGACY !== '1';
    const browser = await chromium.launch({
      headless: true,
      args: metal ? ['--use-angle=metal', '--enable-gpu'] : [],
    });
    this.browser = browser;
    const context = await browser.newContext({
      viewport: { width: opts.lock.profile.width, height: opts.lock.profile.height },
      deviceScaleFactor: 1,
    });
    this.context = context;
    const page = await context.newPage();
    this.page = page;

    // Enforce strict offline boundary: block every request outside the exact local server origin.
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin) || url.startsWith('data:')) {
        return route.continue();
      }
      return route.abort('blockedbyclient');
    });

    await page.goto(`${origin}/?token=${token}`, { waitUntil: 'load' });
    const initInfo = await page.evaluate(
      async (params) => {
        const win = window as unknown as {
          __m4Init: (p: typeof params) => Promise<{
            resolvedBackend: 'webgpu' | 'webgl';
            adapter: string;
            pixiVersion: string;
          }>;
        };
        return win.__m4Init(params);
      },
      {
        width: opts.lock.profile.width,
        height: opts.lock.profile.height,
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
    this.receipt = receipt;

    if (isFallback && !opts.allowFallback) {
      await this.close();
      throw new RenderWorkerError(
        'BACKEND_UNAVAILABLE',
        `Requested "${opts.requestedBackend}" but resolved "${initInfo.resolvedBackend}" (${initInfo.adapter}). Pass --allow-fallback to opt in explicitly.`,
      );
    }

    return receipt;
  }

  getReceipt(): BackendReceipt | null {
    return this.receipt;
  }

  async capture(frame: Frame, signal?: AbortSignal): Promise<{ png: Buffer; captureMs: number }> {
    if (!this.page || !this.lock) {
      throw new RenderWorkerError('RENDER_FAILURE', 'RenderWorker is not open.');
    }
    if (signal?.aborted) {
      throw new RenderWorkerError('CANCELED', 'Render canceled before frame capture.');
    }
    if (this.pendingCount >= this.maxPendingFrames) {
      throw new RenderWorkerError(
        'RENDER_FAILURE',
        `Bounded queue limit exceeded (maxPendingFrames=${this.maxPendingFrames}).`,
      );
    }

    const state: LockedFrameState = evaluateLockedFrame(this.lock, frame, this.skins);
    const neededRefs = new Set<string>([
      ...state.current.assetRefs,
      ...(state.previous ? state.previous.assetRefs : []),
      ...state.nextSceneAssetRefs,
    ]);

    // Stage drawing depends on evaluated values, not absolute or scene clocks.
    const key = process.env.VIDEO_RENDER_LEGACY === '1' ? undefined : JSON.stringify({
      ...state, frame: 0, current: { ...state.current, localFrame: 0 },
      previous: state.previous && { ...state.previous, localFrame: 0 },
    });
    this.pendingCount++;
    const t0 = performance.now();
    try {
      if (key && this.lastCapture?.key === key) {
        const { png } = this.lastCapture;
        const loss = await this.page.evaluate(() =>
          (window as unknown as { __m4ContextLoss: () => string | null }).__m4ContextLoss(),
        );
        if (signal?.aborted) throw new RenderWorkerError('CANCELED', 'Render canceled during frame reuse.');
        if (loss) throw new RenderWorkerError('CONTEXT_LOST', loss);
        return { png, captureMs: performance.now() - t0 };
      }
      const result = await this.page.evaluate(
        async (payload) => {
          const win = window as unknown as {
            __m4CaptureFrame: (
              s: LockedFrameState,
              refs: string[],
            ) => Promise<{ pngBase64?: string; error?: string }>;
          };
          return win.__m4CaptureFrame(payload.state, payload.refs);
        },
        { state, refs: [...neededRefs].sort() },
      );

      if (signal?.aborted) {
        throw new RenderWorkerError('CANCELED', 'Render canceled during frame capture.');
      }
      if (result.error !== undefined) {
        throw new RenderWorkerError(
          'CONTEXT_LOST',
          `Renderer context lost at frame ${frame}: ${result.error}`,
        );
      }
      if (result.pngBase64 === undefined) {
        throw new RenderWorkerError('RENDER_FAILURE', `Empty capture buffer at frame ${frame}`);
      }

      const png = Buffer.from(result.pngBase64, 'base64');
      if (key) this.lastCapture = { key, png };
      return {
        png,
        captureMs: performance.now() - t0,
      };
    } finally {
      this.pendingCount = Math.max(0, this.pendingCount - 1);
    }
  }

  async close(): Promise<void> {
    if (this.page) {
      try {
        await this.page.evaluate(() => {
          const win = window as unknown as { __m4Dispose?: () => void };
          win.__m4Dispose?.();
        });
      } catch {
        // Browser may already be closing after cancellation or context loss.
      }
      this.page = null;
    }
    if (this.context) {
      try {
        await this.context.close();
      } catch {
        // Ignore close errors during teardown.
      }
      this.context = null;
    }
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignore close errors during teardown.
      }
      this.browser = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    delete this.lastCapture;
    this.lock = null;
    this.skins = {};
  }
}

export { presenterRuntime } from './dragon-modules.js';
