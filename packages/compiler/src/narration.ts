import type {FrozenSpeech, LockedCaptionSpan, LockedSceneRecord, SceneSource} from '@video-ai-engine/contracts';

// Keep the clip endpoints exact. Without boundaries the interior cuts are estimates.
export function phraseCaptions(cue: LockedCaptionSpan, fps: number): LockedCaptionSpan[] {
  const tokens = cue.text.trim().split(/\s+/u);
  const length = cue.endFrame-cue.startFrame;
  if (tokens.length<=10 && cue.text.length<=54) return [cue];
  const cuts = [0];
  let start=0;
  while (start<tokens.length) {
    let end=start, chars=0, pause=0;
    while (end<tokens.length && end-start<10) {
      const word=tokens[end] ?? '';
      if (end>start && chars+word.length>54) break;
      chars+=word.length+1;
      end++;
      if (end-start>=4 && /[.,!?;:…]$/u.test(word)) pause=end;
    }
    if (end<tokens.length && pause>start && tokens.length-pause>=3) end=pause;
    else if (tokens.length-end>0 && tokens.length-end<3 && end-start>=6) end=tokens.length-3;
    cuts.push(end);
    start=end;
  }
  if (length<cuts.length-1) return [cue];
  const spans: LockedCaptionSpan[]=[];
  let cursor=cue.startFrame;
  const minimum=Math.max(1,Math.min(Math.round(fps*0.85),Math.floor(length/(cuts.length-1))));
  for (const [i,end] of cuts.slice(1).entries()) {
    const stop=Math.min(cue.endFrame-(cuts.length-i-2)*minimum,
      Math.max(cursor+minimum,cue.startFrame+Math.round(length*end/tokens.length)));
    spans.push({startFrame:cursor,endFrame:stop,text:tokens.slice(cuts[i],end).join(' ')});
    cursor=stop;
  }
  return spans;
}

const hints: Record<string,string> = {
  laptop:'laptop|ứng dụng|phần mềm|slide|máy tính',clock:'tuần|thời gian|thức khuya|mất ngủ',
  phone:'điện thoại|danh bạ|cuộc gọi',coin:'giá|tiền|phí',wallet:'trả tiền|thu nhập',
  document:'tài liệu|quy trình|học nghề',shield:'bảo vệ|sao chép|rủi ro',
  'light-bulb':'ý tưởng|giải pháp|đề xuất', 'graph-panel':'tăng|ước lượng|doanh thu',
};

function matchTime(label:string, scene:SceneSource, speech:Readonly<Record<string,FrozenSpeech>>, fps:number) {
  const terms=(hints[label] ?? label).toLowerCase().split(/[|\n()]/u)
    .map(s=>s.replace(/^\d+\.\s*/u,'').trim()).filter(s=>s.length>2);
  for (const [i,clip] of scene.speech.entries()) {
    const text=clip.text.toLowerCase();
    const at=Math.min(...terms.map(term=>text.indexOf(term)).filter(n=>n>=0));
    if (!Number.isFinite(at)) continue;
    const words=speech[scene.id+':'+i]?.words;
    const index=text.slice(0,at).trim().split(/\s+/u).filter(Boolean).length;
    const word=words?.[index];
    return clip.startFrame+Math.round(word ? word.offsetTicks*fps/1e7 : at/text.length*clip.durationFrames);
  }
  return undefined;
}

export function directNarration(record:LockedSceneRecord, scene:SceneSource, fps:number,
  speech:Readonly<Record<string,FrozenSpeech>>): LockedSceneRecord {
  if (!scene.speech.length || scene.template==='chart' || scene.props?.some(p=>p.id==='trace-loop')) return record;
  const last=scene.durationFrames-1;
  const cues=scene.speech.map(s=>s.startFrame).sort((a,b)=>a-b);
  const props=record.props ?? [];
  const simple=props.filter(p=>{
    const keys=p.keyframes ?? [];
    return keys.length===0 || (keys.length<=2 && p.opacity===0 && keys.at(-1)?.opacity===1 &&
      keys.every(k=>k.frame<=fps*5 && (k.opacity===0 || JSON.stringify(k.position)===JSON.stringify(keys.at(-1)?.position))));
  });
  if (props.length && !simple.length) return record;
  const cards=record.primitives.filter(p=>p.kind==='rect' && /:(node|col):/u.test(p.id));
  const subjects=cards.length ? cards.map(p=>String(record.primitives.find(q=>q.id===p.id+':label')?.text ?? '')) :
    simple.map(p=>p.asset.split('@')[0]?.replace(/^.*\.(prop-)?/u,'') ?? '');
  const hits=subjects.map((name,i)=>Math.min(last,matchTime(name,scene,speech,fps) ??
    (scene.template==='comparison' ? cues[cues.length-subjects.length+i] : undefined) ??
    cues[Math.floor(i*cues.length/subjects.length)] ?? 0));
  const beats=hits.map((frame,index)=>({frame,index})).sort((a,b)=>a.frame-b.frame);
  const primitives=record.primitives.map(p=>{
    if (p.kind==='background') return {...p,direction:{beats,cues}};
    return p;
  });
  const tracks=props.map(p=>{
    const i=simple.indexOf(p);
    if (i<0 || last<4) return p;
    const target=p.keyframes?.at(-1);
    const [x,y]=target?.position ?? p.position;
    const scale=target?.scale ?? p.scale;
    const rotation=target?.rotation ?? p.rotation ?? 0;
    const step=Math.max(Math.round(fps*0.7),Math.ceil(last/160));
    const reveal=Math.min(last-2,Math.max(1,target ? p.keyframes?.[0]?.frame ?? 1 : 1));
    const frames=new Set([reveal,last]);
    for (let f=reveal+step;f<last;f+=step) frames.add(f);
    const accents=[hits[i] ?? reveal,...cues.filter((_,j)=>j%simple.length===i)];
    for (const f of accents.slice(0,25)) for (const d of [0,0.35,0.9]) {
      const key=f+Math.round(d*fps);
      if (key>reveal && key<=last) frames.add(key);
    }
    const keyframes=[...frames].sort((a,b)=>a-b).map(frame=>{
      const phase=(frame-reveal)/fps*1.8+i;
      const pulse=Math.max(0,...accents.map(f=>1-Math.abs((frame-f)/fps-0.35)/0.55));
      const dy=frame===reveal || frame===last ? 0 : 9*Math.sin(phase)+16*pulse;
      return {frame,position:[x,y-dy] as const,opacity:target?.opacity ?? p.opacity ?? 1,
        scale:Math.min(5,scale*(1+0.12*pulse)),rotation:rotation+2.5*Math.sin(phase)*pulse};
    });
    return {...p,keyframes};
  });
  return {...record,primitives,...(tracks.length ? {props:tracks} : {})};
}
