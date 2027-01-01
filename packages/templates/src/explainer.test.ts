import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateProjectSchema } from '@video-ai-engine/contracts';
import { createExplainerScene, expandSceneTemplate, explainerTemplates, suggestExplainer, type ExplainerTemplate } from './index.js';

const ids = Object.keys(explainerTemplates) as ExplainerTemplate[];
const root = 'packs/explainer-v1/';
const manifest = JSON.parse(readFileSync(root+'pack.json','utf8'));
const demo = JSON.parse(readFileSync('docs/examples/explainer.json','utf8'));
describe('Explainer authoring library', () => {
  it('ships distinct art, complete previews and non-overlapping character frames', () => {
    const hashes = new Set();
    for (const asset of manifest.assets) {
      const source = readFileSync(root+asset.source[0]);
      hashes.add(createHash('sha256').update(source).digest('hex'));
      expect(readFileSync(root+asset.thumbnail).readUInt32BE(0)).toBe(0x89504e47);
      if (asset.kind !== 'character') continue;
      const skin = JSON.parse(source.toString());
      const frames = Object.values<number[]>(skin.frames);
      for (const [i,[page,x,y,w,h]] of frames.entries()) {
        for (const [other,u,v,b,c] of frames.slice(i+1)) {
          expect(page!==other || x+w<=u || u+b<=x || y+h<=v || v+c<=y).toBe(true);
        }
      }
    }
    expect(hashes.size).toBe(manifest.assets.length);
    expect(hashes.size).toBeGreaterThan(300);
  });
  it('keeps the validated example in sync with all 30 templates', () => {
    expect(ids).toHaveLength(30);
    expect(demo.scenes).toEqual(ids.map(id=>createExplainerScene(id,{durationFrames:60})));
    expect(validateProjectSchema(demo).valid).toBe(true);
  });
  it.each(ids)('%s resolves all art and fits the panel at reveal', id => {
    const scene = createExplainerScene(id,{durationFrames:30});
    const panel = expandSceneTemplate(scene,demo.profile).find(p=>p.kind==='rect' && p.id.endsWith(':panel'));
    for (const ref of [scene.background,...scene.actors.map(a=>a.asset),...scene.props!.map(p=>p.asset)]) {
      expect(manifest.assets.some(a=>a.id+'@'+a.version===ref)).toBe(true);
    }
    for(const prop of scene.props!) {
      const end=prop.keyframes!.at(-1)!;
      expect(end.frame).toBeLessThan(30);
      const [x,y]=end.position!;
      const r=end.scale!*88;
      if(panel?.kind==='rect') {
        expect(x-r).toBeGreaterThan(panel.x);
        expect(x+r).toBeLessThan(panel.x+panel.width);
        expect(y-r).toBeGreaterThan(panel.y+110);
        expect(y+r).toBeLessThan(panel.y+panel.height);
      }
    }
  });
  it('recognizes phrases, rejects unrelated beats and validates overrides', () => {
    expect(suggestExplainer('Chuoi cung ung!')).toBe('supply-chain');
    expect(suggestExplainer('AI học thế nào?')).toBe('ai-pipeline');
    expect(suggestExplainer('Ai biết?')).toBeUndefined();
    expect(suggestExplainer('')).toBeUndefined();
    expect(()=>createExplainerScene('orbit',{subjects:[]})).toThrow(RangeError);
    expect(()=>createExplainerScene('orbit',{durationFrames:29})).toThrow(RangeError);
  });
});

describe('Directed explainer timing', () => {
  it.each([30,120,108000])('keeps all tracks ordered and bounded at %i frames', durationFrames => {
    for (const id of ids) {
      const scene = createExplainerScene(id,{durationFrames});
      for (const prop of scene.props!) {
        const keys = prop.keyframes!;
        expect(keys.length).toBeLessThanOrEqual(256);
        expect(keys.every((key,i)=>key.frame > (keys[i-1]?.frame ?? 0))).toBe(true);
        expect(keys.at(-1)?.frame).toBe(durationFrames-1);
      }
    }
  });
  it('supports narration cues and rejects impossible timings', () => {
    const scene = createExplainerScene('vital-signs',{cues:[10,80]});
    expect(scene.props!.map(p=>p.keyframes![0]!.frame)).toEqual([10,80]);
    expect(scene.props![0]!.keyframes!.some(k=>(k.scale ?? 0)>scene.props![0]!.keyframes![1]!.scale!)).toBe(true);
    for (const cues of [[1],[0,1],[1,119],[2.5,3]])
      expect(()=>createExplainerScene('vital-signs',{cues})).toThrow(RangeError);
    expect(createExplainerScene('orbit',{motion:'reveal'}).props![0]!.keyframes).toHaveLength(2);
  });
});
