import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadPacks} from '../../packages/catalog/dist/index.js';
import {compileProjectLock} from '../../packages/compiler/dist/index.js';
import {encodeMonoWav} from '../../packages/speech/dist/index.js';
import {directScript} from '../../packages/templates/dist/index.js';

const [, , input, output, voice='Samantha', locale='en-US'] = process.argv;
if (!input || !output) throw new Error('Usage: node scripts/explainer/direct.mjs script.txt output [voice] [locale]');
const script = readFileSync(input,'utf8').trim();
if (!script || script.length > 20000 || script.includes('[[')) throw new Error('Expected 1–20000 plain text characters without speech commands');
const baseline = JSON.parse(readFileSync('docs/examples/midnight.json','utf8')).scenes[0];
mkdirSync(output,{recursive:true});
const speech = {};
const fps = 30;
const board = ['# Storyboard · 30 fps','|Scene|Frame|Voice-over|Visual|','|---|---|---|---|'];
const paragraphs = script.split(/\r?\n\s*\r?\n/);
const beats = paragraphs.map((paragraph,index)=>{
  const id = 'beat-'+(index+1);
  let cursor = index ? 16 : 6;
  const annotation = paragraph.match(/^@([a-z0-9-]+)\s+/);
  const clips = paragraph.slice(annotation?.[0].length ?? 0).split(/\r?\n|(?<=[.!?])\s+/u).map(line=>line.trim()).filter(Boolean).map((text,i)=>{
    const file = join(output,id+'-'+i+'.aiff');
    execFileSync('say',['-v',voice,'-r','152','-o',file,'--',text],{timeout:60000});
    const pcm = execFileSync('ffmpeg',['-loglevel','error','-i',file,'-ar','48000','-ac','1','-f','s16le','pipe:1'],{timeout:60000,maxBuffer:32*1024*1024});
    if (!pcm.length) throw new Error('Empty speech clip '+file);
    const sampleCount = pcm.length/2;
    const wav = encodeMonoWav(new Int16Array(pcm.buffer,pcm.byteOffset,sampleCount));
    const pcmHash = createHash('sha256').update(wav).digest('hex');
    writeFileSync(join(output,pcmHash+'.wav'),wav);
    speech[id+':'+i] = {pcmHash,sampleRate:48000,channels:1,sampleCount,words:[],visemes:[]};
    const durationFrames = Math.ceil(sampleCount*fps/48000);
    const startFrame = cursor;
    cursor += durationFrames + 5;
    return {actor:'narrator',voice,locale,text,lipSync:false,startFrame,durationFrames};
  });
  return {id,clips,recipe:annotation?.[1],durationFrames:Math.max(30,cursor+10)};
});
const scenes = directScript(beats,baseline);
for (const scene of scenes) {
  for (const clip of scene.speech) {
    const names = scene.props.filter(p=>p.keyframes?.some(k=>k.frame===clip.startFrame)).map(p=>p.asset.split('@')[0]);
    const trace = scene.props.some(p=>p.id==='trace-loop') && scene.speech.length===5;
    const action = trace ? ['Clock rolls to 2 AM','Type the program','Start the counter','Shake and warn','Morph loop into question mark'][scene.speech.indexOf(clip)] : names.join(', ') || scene.content.heading;
    board.push(['',scene.id,clip.startFrame,clip.text.replaceAll('|','\\|'),action,''].join('|'));
  }
}
const project = {schemaVersion:1,id:'directed',seed:42,profile:{width:1920,height:1080,fps},scenes};
const packs = loadPacks(['packs/starter','packs/explainer-v1','packs/audio']);
if (!packs.ok) throw new Error(JSON.stringify(packs.errors));
const lock = compileProjectLock(project,packs.registry,speech);
for(const [name,data] of Object.entries({'project.json':project,'final.lock.json':lock}))
  writeFileSync(join(output,name),JSON.stringify(data,null,2)+'\n');
writeFileSync(join(output,'storyboard.md'),board.join('\n')+'\n');
console.log(board.join('\n'),lock.totalFrames);
