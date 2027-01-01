import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import type {SceneSource} from '@video-ai-engine/contracts';
import {directScript} from './director.js';

const baseline: SceneSource = JSON.parse(readFileSync('docs/examples/midnight.json','utf8')).scenes[0];
const clip = (text:string,startFrame:number) => ({text,startFrame,durationFrames:20,actor:'narrator',
  voice:'Linh',locale:'vi-VN',lipSync:false});
const orbit = {id:'a',durationFrames:120,clips:[clip('Trái Đất',6),clip('Mặt Trăng',50)]};

describe('Script direction',()=>{
  it('aligns the reveal to the spoken phrase and carries the moon across scenes',()=>{
    const [a,b] = directScript([orbit,{id:'b',durationFrames:90,clips:[clip('Tên lửa',16)]}],baseline);
    const moon = a!.props!.find(p=>p.asset.includes('.moon'))!;
    expect(moon.keyframes![0]!.frame).toBe(50);
    expect(moon.id).toBe('morph-moon-0');
    expect(b!.props!.find(p=>p.id===moon.id)?.opacity).toBe(1);
    expect(b!.transition.kind).toBe('crossfade');
  });
  it('times effects from measured narration and preserves source text',()=>{
    const clips = ['Two','Code','Counter','Loop','Will it stop?'].map((s,i)=>clip(s,6+30*i));
    const scene = directScript([{id:'night',durationFrames:165,clips}],baseline)[0]!;
    expect(scene.sfx?.map(s=>s.startFrame)).toEqual([36,96]);
    expect(scene.speech).toEqual(clips);
    expect(scene.content.heading).toBe('Will it stop?');
    expect(scene.props![0]!.keyframes![0]!.frame).toBe(36);
  });
  it('rejects unmatched text and overlapping speech',()=>{
    expect(()=>directScript([{...orbit,clips:[clip('unknown',1)]}],baseline)).toThrow(/recipe/);
    expect(()=>directScript([{...orbit,clips:[clip('abc',5),clip('abc',7)]}],baseline)).toThrow(/interval/);
  });
});
