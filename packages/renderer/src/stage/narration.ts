import type {LockedPrimitiveBase, LockedSceneRecord} from '@video-ai-engine/contracts';
import type {CameraSample} from '@video-ai-engine/rig';

interface Plan {
  beats: {frame:number; index:number}[];
  cues: number[];
}
const ease=(x:number)=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};

export function sampleNarration(scene:LockedSceneRecord, frame:number, fps:number, camera:CameraSample,
  primitives:LockedPrimitiveBase[]) {
  const plan=primitives.find(p=>p.kind==='background')?.direction as Plan | undefined;
  if (!plan || !Array.isArray(plan.beats) || !Array.isArray(plan.cues)) return {camera,primitives,auto:false};
  const seconds=frame/fps;
  const current=plan.beats.filter(b=>b.frame<=frame).at(-1);
  const active=current?.index ?? 0;
  const cards=primitives.filter(p=>p.kind==='rect' && /:(node|col):/u.test(p.id));
  const drift=0.5-0.5*Math.cos(seconds*0.48);
  const push=scene.camera.preset.includes('camera-static') ? 0.028*drift : 0;
  const view={...camera,zoom:camera.zoom+push};
  let propIndex=0;
  const inset=scene.template==='diagram' && scene.actors.length===1 && (scene.actors[0]?.x ?? Infinity)<400;
  const place=(x:number)=>inset ? 478+x*0.73 : x;
  const height=Number(primitives.find(p=>p.kind==='background')?.height);
  const title=scene.template==='title' && scene.props?.length===2 && height>0 &&
    scene.props.every(p=>p.position[1]>height*0.6);
  const sampled=primitives.map(p=>{
    if (title && p.id.endsWith(':heading')) return {...p,y:height*0.19};
    if (title && p.id.endsWith(':accent')) return {...p,y:height*0.15};
    if (title && p.id.endsWith(':body')) p={...p,y:height*0.41};
    if(p.kind==='prop' && !p.id.includes(':prop:morph-')) {
      const focus=propIndex++===active;
      if (title) {
        const size=Math.min(1.25,height*0.34/Number(p.height));
        p={...p,width:Number(p.width)*size,height:Number(p.height)*size,
          x:view.centerX+(Number(p.x)-view.centerX)*0.66,y:Number(p.y)-height*0.05};
      }
      return {...p,focus:focus ? 0.65+0.25*Math.sin(seconds*3) : 0};
    }
    if(p.kind==='line' && scene.template==='diagram') {
      const t=ease((seconds-0.45)/1.25);
      return {...p,x1:place(Number(p.x1)),x2:place(Number(p.x1)+(Number(p.x2)-Number(p.x1))*t),
        y2:Number(p.y1)+(Number(p.y2)-Number(p.y1))*t,flow:(seconds/3)%1,stroke:'#66d9ef'};
    }
    const i=cards.findIndex(c=>p.id===c.id || p.id.startsWith(c.id+':'));
    if(i>=0) {
      const card=cards[i];
      if (inset && card) {
        const center=Number(card.x)+Number(card.width)/2;
        p={...p,x:Number(p.x)+place(center)-center};
      }
      const intro=ease((seconds-i*0.22)/0.45);
      const emphasis=i===active;
      const color=emphasis ? '#ffe196' : '#f8fafc';
      const y=Number(p.y)+24*(1-intro)-(emphasis ? 5*drift : 0);
      if(p.kind==='rect') return {...p,y,chartAlpha:intro,fill:emphasis?'#164665':'#0f172a',
        stroke:emphasis?'#ffc962':'#38bdf8',progress:emphasis?(seconds/3)%1:0};
      if(p.id.endsWith(':value') && /^\d+\s*%$/u.test(String(p.text))) {
        const fraction=parseInt(String(p.text),10)/100;
        const amount=ease((seconds-0.3-i*0.22)/1.1);
        return {...p,y,color,chartAlpha:intro,text:Math.round(fraction*amount*100)+' %',
          bar:Math.min(1,fraction*amount)};
      }
      return {...p,y,color,chartAlpha:intro};
    }
    if (p.id.endsWith(':body')) {
      const alpha=ease((seconds-0.45)/0.45);
      return {...p,chartAlpha:alpha,y:Number(p.y)+18*(1-alpha)};
    }
    return p;
  });
  return {camera:view,primitives:sampled,auto:true};
}
