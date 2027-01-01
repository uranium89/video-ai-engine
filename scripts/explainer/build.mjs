import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {illustrations} from './library.mjs';
import {characters} from './characters.mjs';

const {chromium}=createRequire(new URL('../../packages/renderer/package.json',import.meta.url))('playwright');
const root='packs/explainer-v1';
const version='1.0.0';
const assets=[];
function write(file,data){
  mkdirSync(root+'/'+file.slice(0,file.lastIndexOf('/')+1),{recursive:true});
  writeFileSync(root+'/'+file,data);
  return file;
}
const json=data=>JSON.stringify(data,null,2)+'\n';
const browser=await chromium.launch();
try {
  const page=await browser.newPage();
  async function png(file,body,width,height,view){
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${view}">${body}</svg>`;
    const data=await page.evaluate(async source=>{
      const image=new Image();
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source);
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;
      canvas.height=image.height;
      canvas.getContext('2d').drawImage(image,0,0);
      return canvas.toDataURL().split(',')[1];
    },svg);
    const bytes=Buffer.from(data,'base64');
    write(file,bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }
  function register(name,kind,tags,source,width,height,extra={}){
    assets.push({id:'explainer.'+name,version,kind,tags:[...new Set([...tags,kind])],styleFamily:'editorial-flat',
      source,rightsId:'original-explainer',bounds:{width,height},thumbnail:'previews/'+name+'.png',...extra});
  }
  for(const [name,kind,tags,body] of illustrations()){
    const bg=kind==='background';
    const [w,h,view]=bg?[1920,1080,'1600 900']:[176,176,'100 100'];
    const file='source/'+kind+'/'+name+'.png';
    await png(file,body,w,h,view);
    await png('previews/'+name+'.png',body,bg?320:128,bg?180:128,view);
    register(name,kind,tags,[file],w,h,bg?{}:{anchor:{x:.5,y:.5}});
  }
  for(const {name,frames,art,details,preview} of characters()){
    const base='source/'+name+'/';
    const files=[base+'skin.json',base+'art.png',base+'details.png'];
    const skeleton='starter.humanoid@1.0.0';
    const textures=[await png(files[1],art,640,640,'640 640'),await png(files[2],details,544,192,'544 192')];
    write(files[0],json({id:'explainer.'+name+'@'+version,skeleton,textures,flipFoot:false,frames}));
    await png('previews/'+name+'.png',preview,160,160,'256 256');
    register(name,'character',[name,'cutout-v1','presenter'],files,480,900,{anchor:{x:.5,y:1},skeleton});
  }
  write('pack.json',json({schemaVersion:1,id:'explainer',version,dependencies:[{id:'starter',version}],assets,
    rights:[{id:'original-explainer',origin:'original',creator:'video-ai-engine',license:'LicenseRef-OwnerDraftReview',
      proof:'rights/provenance.txt',commercialVideo:true,redistributeSource:false,redistributeRuntime:false,
      attribution:'Original procedural illustrations by video-ai-engine.'}]}));
  console.log(assets.length,'assets');
} finally {await browser.close();}
