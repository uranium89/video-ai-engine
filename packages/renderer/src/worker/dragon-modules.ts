import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CutoutSkins } from '@video-ai-engine/rig';

export function presenterRuntime(skins: CutoutSkins = {}) {
  if (!skins['starter.presenter-a@2.0.0'] && !skins['starter.presenter-b@2.0.0']) return undefined;
  return process.env.VIDEO_RIG === 'mesh' ? 'mesh-v1' : 'dragonbones-8.0.3-v1';
}

// Resolve only the pinned package's static imports at startup. Never translate a
// request path to disk. Relative module imports otherwise drop the session token.
export function dragonModules(token: string, skins?: CutoutSkins) {
  const modules = new Map<string, string>();
  const runtime = presenterRuntime(skins);
  if (!runtime || runtime === 'mesh-v1') return modules;
  const root = dirname(fileURLToPath(import.meta.resolve('pixi-dragonbones-runtime')));
  function visit(route: string) {
    if (modules.has(route)) return;
    if (!route.startsWith('/dragon/') || !route.endsWith('.mjs')) throw new Error('Invalid DragonBones module');
    modules.set(route, '');
    const source = readFileSync(resolve(root, route.slice('/dragon/'.length)), 'utf8');
    modules.set(route, source.replace(/"(pixi\.js|\.{1,2}\/[^"]+\.mjs)"/g, (_, spec: string) => {
      const path = spec === 'pixi.js' ? '/pixi.min.mjs' : new URL(spec, 'http://localhost' + route).pathname;
      if (spec !== 'pixi.js') visit(path);
      return JSON.stringify(path + '?token=' + token);
    }));
  }
  visit('/dragon/pixi/PixiFactory.mjs');
  return modules;
}

export function dragonFactoryImport(token: string, modules: Map<string, string>) {
  return modules.size ? `import { PixiFactory } from '/dragon/pixi/PixiFactory.mjs?token=${token}';` : 'const PixiFactory = null;';
}
