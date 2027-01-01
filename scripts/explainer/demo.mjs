import {writeFileSync} from 'node:fs';
import {createExplainerScene,explainerTemplates,suggestExplainer} from '../../packages/templates/dist/index.js';

const lines=process.argv.slice(2);
const scenes=lines.length?lines.map((heading,i)=>{
  const key=suggestExplainer(heading);
  if(!key) throw new Error('No matching template for line '+(i+1));
  return createExplainerScene(key,{id:'beat-'+i,heading});
}):Object.keys(explainerTemplates).map(key=>createExplainerScene(key,{durationFrames:60}));
const project={schemaVersion:1,id:'explainer-demo',seed:42,profile:{width:1920,height:1080,fps:30},scenes};
if(lines.length) console.log(JSON.stringify(project,null,2));
else writeFileSync('docs/examples/explainer.json',JSON.stringify(project,null,2)+'\n');
