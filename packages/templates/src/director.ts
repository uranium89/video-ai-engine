import type {SceneSource, SpeechSource} from '@video-ai-engine/contracts';
import {createExplainerScene, explainerTemplates, suggestExplainer, type ExplainerTemplate} from './explainer.js';

export interface ScriptBeat {
  id: string;
  clips: readonly SpeechSource[];
  durationFrames: number;
  recipe?: ExplainerTemplate;
  heading?: string;
}

const subjects: Record<string,string> = {
  heart:'trái tim', pulse:'nhịp tim', rocket:'tên lửa', moon:'mặt trăng', planet:'trái đất',
  plane:'máy bay', truck:'xe tải', ship:'tàu', key:'chìa khóa', lock:'ổ khóa', cash:'tiền mặt',
  card:'thẻ', tree:'cây', sprout:'mầm', camera:'máy quay', robot:'rô bốt', train:'tàu',
};
function words(text: string) {
  return ' '+text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
}

function selectScene(beat: ScriptBeat, midnight: SceneSource): SceneSource {
  const {id,clips,durationFrames} = beat;
  const text = clips.map(c=>c.text).join(' ');
  let endFrame = 0;
  if (!clips.length) throw new RangeError('Missing narration in '+id);
  for (const clip of clips) {
    if (!Number.isInteger(clip.startFrame) || !Number.isInteger(clip.durationFrames) ||
        clip.durationFrames<1 || clip.startFrame<endFrame || clip.startFrame+clip.durationFrames>durationFrames)
      throw new RangeError('Invalid narration interval in '+id);
    endFrame = clip.startFrame+clip.durationFrames;
  }
  if (!beat.recipe && /\bcode\b|lập trình/iu.test(text) && /\bloop\b|vòng lặp/iu.test(text)) {
    const at = (i:number, ratio:number) => (clips.length===5 ? clips[i]?.startFrame : undefined) ?? Math.floor(durationFrames*ratio);
    const warning = at(3,0.7);
    const typing = at(1,0.16);
    const end = durationFrames-1;
    return {...midnight,id,durationFrames,speech:clips,
      content:{kind:'title',heading:beat.heading ?? (text.endsWith('?') ? clips.at(-1)?.text ?? text : midnight.content.heading ?? '')},
      camera:{...midnight.camera,durationFrames},
      props:midnight.props?.map(prop=>{
        const keys = new Map<number,NonNullable<typeof prop.keyframes>[number]>();
        for (const k of prop.keyframes ?? []) {
          const frame = Math.max(1,Math.min(end,k.frame<200 ? typing+k.frame-30 : warning+k.frame-210));
          keys.set(frame,{...keys.get(frame),...k,frame});
        }
        return {...prop,keyframes:[...keys.values()].sort((a,b)=>a.frame-b.frame)};
      }) ?? [],
      sfx:[{asset:'audio.typing@1.0.0',startFrame:typing,volume:0.32},
        {asset:'audio.error@1.0.0',startFrame:warning,volume:0.22}]};
  }
  const recipe = beat.recipe ?? suggestExplainer(text);
  if (!recipe) throw new RangeError('No matching recipe for '+id+'; supply a recipe explicitly');
  const source = createExplainerScene(recipe,{id,durationFrames});
  const slots = source.props ?? [];
  const cues = slots.map((p,i)=>{
    const name = p.asset.split('@')[0]?.slice('explainer.'.length) ?? '';
    const match = clips.find(c=>[name,subjects[name]].some(term=>term && words(c.text).includes(words(term))));
    const clip = match ?? clips[Math.floor(i*clips.length/slots.length)];
    if (!clip) throw new RangeError('Missing cue in '+id);
    const stagger = clips.length===1 && !match ? Math.round(clip.durationFrames*i/slots.length) : 0;
    return Math.max(1,Math.min(durationFrames-2,clip.startFrame+stagger));
  });
  const scene = createExplainerScene(recipe,{id,durationFrames,cues,heading:beat.heading ?? explainerTemplates[recipe][1]});
  return {...scene,speech:clips};
}

export function directScript(beats: readonly ScriptBeat[], midnight: SceneSource): SceneSource[] {
  if (!beats.length) throw new RangeError('Empty script');
  const scenes = beats.map(beat=>selectScene(beat,midnight));
  return scenes.map((source,index)=>{
    const scene = {...source,props:(source.props ?? []).map((prop,i)=>{
      if (!prop.id.startsWith('slot-')) return prop;
      const occurrence = (source.props ?? []).slice(0,i).filter(p=>p.asset===prop.asset).length;
      const shared = (other?:SceneSource) => other?.props?.filter(p=>p.asset===prop.asset)[occurrence];
      const incoming = shared(scenes[index-1]);
      if (!incoming && !shared(scenes[index+1])) return prop;
      const id = 'morph-'+prop.asset.slice('explainer.'.length,prop.asset.indexOf('@'))+'-'+occurrence;
      const pose = prop.keyframes?.[1];
      if (!incoming || !pose?.position || !pose.scale) return {...prop,id};
      // A continuing subject is already visible when the next scene starts.
      return {...prop,id,position:pose.position,scale:pose.scale,opacity:1,keyframes:(prop.keyframes ?? []).slice(2)};
    })};
    return index ? {...scene,transition:{kind:'crossfade',durationFrames:Math.min(15,Math.floor(scene.durationFrames/2))}} : scene;
  });
}
