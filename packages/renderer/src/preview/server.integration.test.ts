import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectLock } from '@video-ai-engine/contracts';
import { startPreviewServer, type PreviewServerHandle } from './server.js';

function makeMinimalLock(): ProjectLock {
  return {
    schemaVersion: 1,
    compilerVersion: '1.0.0-m2',
    templateVersion: '1.0.0-m2',
    projectId: 'preview-security-test',
    profile: { width: 1280, height: 720, fps: 30 },
    seed: 1,
    totalFrames: 60,
    totalSamples: 96000,
    assets: [],
    scenes: [
      {
        id: 's1',
        template: 'title',
        startFrame: 0,
        endFrame: 60,
        durationFrames: 60,
        backgroundRef: 'starter.studio@1.0.0',
        actors: [],
        motions: [],
        expressions: [],
        speech: [],
        captions: [],
        primitives: [],
        camera: {
          preset: 'starter.camera-static@1.0.0',
          startFrame: 0,
          durationFrames: 60,
          from: { center: [640, 360], zoom: 1 },
          to: { center: [640, 360], zoom: 1 },
        },
        transition: { kind: 'cut', durationFrames: 0 },
      },
    ],
    captions: [],
    speech: [],
    lockHash: 'a'.repeat(64),
  };
}

describe('Preview server security (BR-M4-006, BR-M5-001)', () => {
  let handle: PreviewServerHandle | undefined;

  afterEach(async () => {
    if (handle) {
      await handle.close();
      handle = undefined;
    }
  });

  it('BR-AUD-01 protects preview WAV and supports seeking by byte range', async () => {
    handle = await startPreviewServer({ lock: makeMinimalLock(), assetFiles: {}, wav: Buffer.from('RIFF') });
    const url = new URL('/api/mix.wav', handle.url);
    expect((await fetch(url)).status).toBe(401);
    url.searchParams.set('token', handle.token);
    const res = await fetch(url, { headers: { range: 'bytes=1-2' } });
    expect(res.status).toBe(206);
    expect(await res.text()).toBe('IF');
    expect((await fetch(url, { headers: { range: 'bytes=8-' } })).status).toBe(416);
  });

  it('binds to loopback 127.0.0.1 and rejects requests without a valid session token', async () => {
    handle = await startPreviewServer({ lock: makeMinimalLock(), assetFiles: {} });
    const base = `http://127.0.0.1:${handle.port}`;

    expect(handle.url.startsWith('http://127.0.0.1:')).toBe(true);

    const noToken = await fetch(`${base}/api/frame?f=0`);
    expect(noToken.status).toBe(401);

    const wrongToken = await fetch(`${base}/api/frame?f=0`, {
      headers: { 'x-preview-token': 'invalid' },
    });
    expect(wrongToken.status).toBe(401);
  });

  it('enforces offline CSP and omits wildcard CORS headers on index route', async () => {
    handle = await startPreviewServer({ lock: makeMinimalLock(), assetFiles: {} });
    const res = await fetch(handle.url);

    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects path traversal and out-of-range frame indices', async () => {
    handle = await startPreviewServer({ lock: makeMinimalLock(), assetFiles: {} });
    const base = `http://127.0.0.1:${handle.port}`;
    const headers = { 'x-preview-token': handle.token };

    const traversal = await fetch(`${base}/assets/../../etc/passwd`, { headers });
    expect(traversal.status).toBe(404);

    const badFrame = await fetch(`${base}/api/frame?f=999`, { headers });
    expect(badFrame.status).toBe(400);

    const okFrame = await fetch(`${base}/api/frame?f=0`, { headers });
    expect(okFrame.status).toBe(200);
    const state = (await okFrame.json()) as { frame: number; current: { sceneId: string } };
    expect(state.frame).toBe(0);
    expect(state.current.sceneId).toBe('s1');
  });
});
