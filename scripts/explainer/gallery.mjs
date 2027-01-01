import {readFileSync,writeFileSync} from 'node:fs';
import {explainerTemplates} from '../../packages/templates/dist/index.js';

const root='packs/explainer-v1';
const {assets}=JSON.parse(readFileSync(root+'/pack.json','utf8'));
const lines=['# Explainer gallery','','[Authoring guide](../../docs/EXPLAINER.md)','','## Scene templates','',
  '| Template | Example | Subjects in reveal order |','|---|---|---|'];
for(const [key,[,heading,,, ...slots]] of Object.entries(explainerTemplates)){
  lines.push('| `'+key+'` | '+heading+' | '+slots.map(([name])=>name).join(', ')+' |');
}
lines.push('','## Illustrations','','Reference each name as `explainer.<name>@1.0.0`.','');
const groups=new Map();
for(const asset of assets){
  const group=asset.kind==='prop'?asset.tags[0]:asset.kind;
  if(!groups.has(group)) groups.set(group,[]);
  groups.get(group).push(asset);
}
for(const [group,items] of groups){
  const n=group==='background'?3:5;
  lines.push('### '+group,'','|'+ ' Preview |'.repeat(n),'|'+ ' --- |'.repeat(n));
  for(let i=0;i<items.length;i+=n){
    lines.push('|'+items.slice(i,i+n).map(asset=>{
      const name=asset.id.split('.')[1];
      return ' !['+name+']('+asset.thumbnail+')<br>`'+name+'` |';
    }).join(''));
  }
  lines.push('');
}
writeFileSync(root+'/README.md',lines.join('\n'));
