import type {LockedPrimitiveBase} from '@video-ai-engine/contracts';
import type {EvaluatedSceneState} from './locked-evaluator.js';

// Work in screen space because each side of the transition owns a different camera.
export function morphProps(previous: EvaluatedSceneState, current: EvaluatedSceneState, progress: number) {
  const t = progress*progress*(3-2*progress);
  const mix = (a:number,b:number) => a+(b-a)*t;
  const key = (p:LockedPrimitiveBase) => p.id.slice(p.id.lastIndexOf(':')+1);
  const sources = previous.primitives.filter(p=>p.kind==='prop' && Number(p.opacity)>0);
  const moved = new Map<LockedPrimitiveBase,LockedPrimitiveBase>();
  for (const b of current.primitives) {
    if (b.kind!=='prop') continue;
    const explicit=key(b).startsWith('morph-');
    if (!explicit && !(previous.autoDirected && current.autoDirected)) continue;
    const a = sources.find(p=>!moved.has(p) && (explicit ? key(p)===key(b) : p.assetRef===b.assetRef));
    if (!a) continue;
    const from = previous.camera, to = current.camera;
    const x = mix((Number(a.x)-from.centerX)*from.zoom,(Number(b.x)-to.centerX)*to.zoom);
    const y = mix((Number(a.y)-from.centerY)*from.zoom,(Number(b.y)-to.centerY)*to.zoom);
    const width = mix(Number(a.width)*from.zoom,Number(b.width)*to.zoom);
    const height = mix(Number(a.height)*from.zoom,Number(b.height)*to.zoom);
    const angle = Number(b.rotation)-Number(a.rotation);
    const rotation = Number(a.rotation)+t*(angle-360*Math.round(angle/360));
    for (const [p,cam] of [[a,from],[b,to]] as const) {
      moved.set(p,{...p,x:cam.centerX+x/cam.zoom,y:cam.centerY+y/cam.zoom,
        width:width/cam.zoom,height:height/cam.zoom,rotation});
    }
  }
  const apply = (scene:EvaluatedSceneState, headingAlpha:number) => moved.size ?
    {...scene,primitives:scene.primitives.map(p=>p.id.endsWith(':heading') ?
      {...p,headingAlpha} : moved.get(p) ?? p)} : scene;
  return {previous:apply(previous,Math.max(0,1-progress*3)),
    current:apply(current,Math.max(0,3*progress-2))};
}
