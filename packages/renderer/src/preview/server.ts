import { dragonModules, dragonFactoryImport } from '../worker/dragon-modules.js';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ProjectLock } from '@video-ai-engine/contracts';
import type { CutoutSkins } from '@video-ai-engine/rig';
import { checkCutoutResources } from '../stage/cutout.js';
import { evaluateLockedFrame } from '../stage/locked-evaluator.js';
import { SHARED_PIXI_STAGE_HELPERS } from '../stage/pixi-stage-script.js';

export interface PreviewServerOptions {
  readonly lock: ProjectLock;
  readonly assetFiles: Readonly<Record<string, string>>;
  readonly skins?: CutoutSkins;
  readonly wav?: Uint8Array;
  readonly port?: number;
}

export interface PreviewServerHandle {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  close(): Promise<void>;
}

const PIXI_DIST_PATH = resolve(
  import.meta.dirname,
  '../../node_modules/pixi.js/dist/pixi.min.mjs',
);

function buildPreviewHtml(token: string, lock: ProjectLock, hasAudio: boolean): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Preview — ${lock.projectId}</title>
  <style>
    :root {
      --bg: #0b1120;
      --surface: #111827;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: system-ui, -apple-system, sans-serif;
      background: var(--bg); color: var(--text);
      display: grid; grid-template-columns: 1fr 320px; grid-template-rows: 1fr auto;
      height: 100vh; overflow: hidden;
    }
    main {
      display: flex; align-items: center; justify-content: center;
      padding: 16px; min-width: 0; min-height: 0;
    }
    canvas {
      max-width: 100%; max-height: 100%; width: auto; height: auto;
      border: 1px solid var(--border); border-radius: 6px; background: #000;
    }
    aside {
      border-left: 1px solid var(--border); background: var(--surface);
      padding: 16px; overflow-y: auto; font-size: 13px;
    }
    aside h2 { margin: 0 0 12px; font-size: 14px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--accent); }
    .kv { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #1e293b; gap: 8px; }
    .kv span:first-child { color: var(--muted); }
    .kv span:last-child { font-variant-numeric: tabular-nums; text-align: right; word-break: break-all; }
    footer {
      grid-column: 1 / 3; border-top: 1px solid var(--border); background: var(--surface);
      padding: 12px 16px; display: flex; align-items: center; gap: 12px;
    }
    button {
      background: #1e293b; color: var(--text); border: 1px solid var(--border);
      border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 13px;
    }
    button:hover { border-color: var(--accent); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    input[type=range] { flex: 1; accent-color: var(--accent); }
    .mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; font-size: 12px; }
    @media (max-width: 900px) {
      body { grid-template-columns: 1fr; grid-template-rows: 1fr auto auto; }
      aside { border-left: none; border-top: 1px solid var(--border); max-height: 180px; }
      footer { grid-column: 1; }
    }
  </style>
</head>
<body>
  <main><canvas id="stage" aria-label="Video preview canvas"></canvas></main>
  <aside aria-label="Frame diagnostics">
    <h2>Diagnostics</h2>
    <div class="kv"><span>Project</span><span>${lock.projectId}</span></div>
    <div class="kv"><span>Backend</span><span id="d-backend">initializing…</span></div>
    <div class="kv"><span>Profile</span><span>${lock.profile.width}×${lock.profile.height} @ ${lock.profile.fps}fps</span></div>
    <div class="kv"><span>Frame</span><span id="d-frame">0 / ${lock.totalFrames - 1}</span></div>
    <div class="kv"><span>Scene</span><span id="d-scene">-</span></div>
    <div class="kv"><span>Template</span><span id="d-template">-</span></div>
    <div class="kv"><span>Transition</span><span id="d-transition">-</span></div>
    <div class="kv"><span>Camera Zoom</span><span id="d-zoom">-</span></div>
    <div class="kv"><span>Mouth</span><span id="d-mouth">-</span></div>
    <div class="kv"><span>Expression</span><span id="d-expr">-</span></div>
    <div class="kv"><span>Dropped</span><span id="d-dropped">0</span></div>
    <div class="kv"><span>Offline</span><span>token-locked</span></div>
  </aside>
  <footer>
    <button id="btn-prev" aria-label="Previous frame">◀</button>
    <button id="btn-play" aria-label="Play or pause">Play</button>
    <button id="btn-next" aria-label="Next frame">▶</button>
    <input id="scrubber" type="range" min="0" max="${Math.max(0, lock.totalFrames - 1)}" value="0" aria-label="Seek frame" />
    <span id="lbl-frame" class="mono">0 / ${lock.totalFrames - 1}</span>
    <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
      <input id="chk-captions" type="checkbox" checked /> Captions
    </label>
  </footer>
  <script type="module">
    import * as PIXI from '/pixi.min.mjs?token=${token}';
    RUNTIME_FACTORY
    ${SHARED_PIXI_STAGE_HELPERS}

    const TOKEN = ${JSON.stringify(token)};
    const TOTAL = ${lock.totalFrames};
    const FPS = ${lock.profile.fps};
    const WIDTH = ${lock.profile.width};
    const HEIGHT = ${lock.profile.height};

    const canvas = document.getElementById('stage');
    const app = new PIXI.Application();
    await app.init({
      canvas,
      width: WIDTH,
      height: HEIGHT,
      resolution: 1,
      autoStart: false,
      antialias: true,
      backgroundColor: 0x020617,
      preference: 'webgl',
    });

    document.getElementById('d-backend').textContent =
      app.renderer.type === PIXI.RendererType.WEBGPU ? 'webgpu' : 'webgl';

    const prevLayer = new PIXI.Container();
    const currLayer = new PIXI.Container();
    app.stage.addChild(prevLayer);
    app.stage.addChild(currLayer);

    const manifestRes = await fetch('/api/assets?token=' + encodeURIComponent(TOKEN));
    const manifest = await manifestRes.json();
    const textures = new Map();
    for (const item of manifest) {
      const tex = await PIXI.Assets.load(item.url);
      textures.set(item.ref, tex);
    }

    const soundtrack = ${hasAudio} ? new Audio('/api/mix.wav?token=' + encodeURIComponent(TOKEN)) : null;
    if (soundtrack) soundtrack.loop = true;
    let currentFrame = 0;
    let playing = false;
    let dropped = 0;
    let showCaptions = true;
    let lastTick = 0;
    let accumulator = 0;
    let latestRequest = 0;

    async function renderFrame(f) {
      const request = ++latestRequest;
      currentFrame = Math.max(0, Math.min(TOTAL - 1, Math.floor(f)));
      const res = await fetch('/api/frame?f=' + currentFrame + '&token=' + encodeURIComponent(TOKEN));
      const state = await res.json();
      // Rapid scrubbing can finish an earlier frame after a later one.
      if (request !== latestRequest) return;
      renderLockedFrameToStage(PIXI, app, prevLayer, currLayer, state, textures, showCaptions);

      document.getElementById('scrubber').value = String(currentFrame);
      document.getElementById('lbl-frame').textContent = currentFrame + ' / ' + (TOTAL - 1);
      document.getElementById('d-frame').textContent = currentFrame + ' (local ' + state.current.localFrame + ')';
      document.getElementById('d-scene').textContent = state.current.sceneId;
      document.getElementById('d-template').textContent = state.current.template;
      document.getElementById('d-transition').textContent = state.transition.active
        ? state.transition.kind + ' (' + Math.round(state.transition.progress * 100) + '%)'
        : state.transition.kind;
      document.getElementById('d-zoom').textContent = state.current.camera.zoom.toFixed(2) + 'x';
      const firstActor = state.current.actors[0];
      document.getElementById('d-mouth').textContent = firstActor ? firstActor.mouth : '-';
      document.getElementById('d-expr').textContent = firstActor ? firstActor.expression : '-';
      document.getElementById('d-dropped').textContent = String(dropped);
    }

    function loop(now) {
      if (!playing) return;
      if (soundtrack) {
        const frame = Math.floor(soundtrack.currentTime * FPS) % TOTAL;
        if (frame !== currentFrame) renderFrame(frame).then(() => requestAnimationFrame(loop));
        else requestAnimationFrame(loop);
        return;
      }
      if (!lastTick) lastTick = now;
      const dt = now - lastTick;
      lastTick = now;
      const frameMs = 1000 / FPS;
      accumulator += dt;
      if (accumulator >= frameMs) {
        const steps = Math.floor(accumulator / frameMs);
        if (steps > 1) dropped += steps - 1;
        accumulator -= steps * frameMs;
        const next = (currentFrame + steps) % TOTAL;
        renderFrame(next).then(() => requestAnimationFrame(loop));
      } else {
        requestAnimationFrame(loop);
      }
    }

    function togglePlay() {
      playing = !playing;
      if (soundtrack) {
        if (playing) {
          soundtrack.currentTime = currentFrame / FPS;
          soundtrack.play().catch(error => {
            if (error.name === 'AbortError') return;
            playing = false;
            document.getElementById('btn-play').textContent = 'Retry audio';
          });
        } else soundtrack.pause();
      }
      document.getElementById('btn-play').textContent = playing ? 'Pause' : 'Play';
      if (playing) {
        lastTick = 0;
        accumulator = 0;
        requestAnimationFrame(loop);
      }
    }

    document.getElementById('btn-play').addEventListener('click', togglePlay);
    document.getElementById('btn-prev').addEventListener('click', () => { playing = false; soundtrack?.pause(); document.getElementById('btn-play').textContent = 'Play'; renderFrame(currentFrame - 1); });
    document.getElementById('btn-next').addEventListener('click', () => { playing = false; soundtrack?.pause(); document.getElementById('btn-play').textContent = 'Play'; renderFrame(currentFrame + 1); });
    document.getElementById('scrubber').addEventListener('input', (e) => {
      playing = false;
      soundtrack?.pause();
      document.getElementById('btn-play').textContent = 'Play';
      renderFrame(Number(e.target.value));
    });
    document.getElementById('chk-captions').addEventListener('change', (e) => {
      showCaptions = Boolean(e.target.checked);
      renderFrame(currentFrame);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      if (e.code === 'ArrowLeft') { e.preventDefault(); renderFrame(currentFrame - (e.shiftKey ? 30 : 1)); }
      if (e.code === 'ArrowRight') { e.preventDefault(); renderFrame(currentFrame + (e.shiftKey ? 30 : 1)); }
    });

    await renderFrame(0);
  </script>
</body>
</html>`;
}

/**
 * Starts an offline loopback preview server locked with a random per-session token (BR-M4-006).
 * Uses evaluateLockedFrame directly on Node so preview state is guaranteed identical to export.
 */
export async function startPreviewServer(
  opts: PreviewServerOptions,
): Promise<PreviewServerHandle> {
  checkCutoutResources(opts.lock, opts.assetFiles, opts.skins);
  const token = randomBytes(32).toString('hex');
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

  const html = buildPreviewHtml(token, opts.lock, !!opts.wav).replace('RUNTIME_FACTORY', dragonFactoryImport(token, modules));

  const server: Server = createServer((req, res) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
    const reqToken = parsed.searchParams.get('token') ?? req.headers['x-preview-token'];
    if (reqToken !== token) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Unauthorized: valid session token required.');
      return;
    }

    if (parsed.pathname === '/' || parsed.pathname === '/index.html') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        'cache-control': 'no-store',
      });
      res.end(html);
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

    if (parsed.pathname === '/api/assets') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(assetManifest));
      return;
    }

    if (parsed.pathname === '/api/mix.wav' && opts.wav) {
      const wav = opts.wav;
      const range = req.headers.range;
      const match = range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = Number(match?.[1] ?? 0);
      const end = Math.min(Number(match?.[2] || wav.length - 1), wav.length - 1);
      if ((range && !match) || start > end) {
        res.writeHead(416, { 'content-range': 'bytes */' + wav.length });
        res.end();
        return;
      }
      res.writeHead(range ? 206 : 200, {
        'content-type': 'audio/wav', 'cache-control': 'no-store', 'accept-ranges': 'bytes',
        'content-length': end - start + 1,
        ...(range ? { 'content-range': 'bytes ' + start + '-' + end + '/' + wav.length } : {}),
      });
      res.end(wav.subarray(start, end + 1));
      return;
    }

    if (parsed.pathname === '/api/frame') {
      const fParam = parsed.searchParams.get('f');
      const frameNum = Number(fParam);
      if (!Number.isInteger(frameNum) || frameNum < 0 || frameNum >= opts.lock.totalFrames) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: `Frame must be integer in [0, ${opts.lock.totalFrames - 1}]` }));
        return;
      }
      const state = evaluateLockedFrame(opts.lock, frameNum, opts.skins);
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(state));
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

  await new Promise<void>((resolveListen) =>
    server.listen(opts.port ?? 0, '127.0.0.1', resolveListen),
  );
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind preview server to 127.0.0.1');
  }

  return {
    url: `http://127.0.0.1:${addr.port}/?token=${token}`,
    port: addr.port,
    token,
    close(): Promise<void> {
      server.closeAllConnections();
      return new Promise((resolveClose) => server.close(() => resolveClose()));
    },
  };
}
