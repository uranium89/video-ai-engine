import {themes,ink,paper,gold,sea,coral,blue,rect,dot,path,place,group} from './art.mjs';

const roles={
 doctor:[paper,'aid'], engineer:[gold,'chip'], scientist:[sea,'flask'], teacher:[blue,'pencil'],
 customer:[coral,'bag'], analyst:['#9576ee','rise'], farmer:['#8fc452','leaf'],
 pilot:['#4165aa','plane'], historian:['#d79561','scroll'], courier:['#e95545','parcel'],
};
// Destination rectangles in starter.humanoid bone space.
const pivots={
 head:[-105,-232,202,239],body:[-106,-295,212,315],'arm-upper':[-41,-42,82,192],
 foot:[-46,-37,118,64],neck:[-39,-96,78,126],waist:[-101,-93,202,158],
 thigh:[-57,-48,116,232],shin:[-57,-37,124,204],'arm-lower':[-35,-30,70,164],
 hand:[-39,-15,79,109],wave:[-48,-15,90,121],palm:[-36,-15,86,112],
 knee:[-54,-45,114,105],point:[-39,-15,80,128],
};
export function* characters(){
 for(const [index,[name,[coat,badge]]] of Object.entries(roles).entries()){
  const skin=['#ffc496','#af654a','#dd8f64','#ffdbad'][index%4];
  const hair=[ink,'#523031','#8b4635','#382236','#574452'][index%5];
  const pants='#213956';
  const frames={}, pages=['',''];
  const parts={};
  const slots=[
    [0,0],[205,0],[510,70],[0,242],[510,0],[0,405],[120,405],[245,530],
    [420,0],[505,204],[245,405],[507,380],[326,405],[418,405],
  ];
  function add(key,body,pivot=pivots[key]){
    const i=Object.keys(frames).length;
    const page=i<14?0:1;
    const j=i-14;
    const [x,y]=slots[i]??(j<9?[j%3*128,Math.floor(j/3)*56]:[384+(j-9)%2*78,Math.floor((j-9)/2)*48]);
    const [, ,w,h]=pivot;
    frames[key]=[page,x,y,w,h,...pivot];
    parts[key]=body;
    pages[page]+=place(body,x,y);
  }
  const cap=['engineer','pilot','farmer','courier'].includes(name);
  add('head',rect(9,14,184,211,hair,70)+dot(18,149,18,skin)+dot(184,149,18,skin)+
    rect(24,50,154,181,skin,67)+path('M17 107Q2 5 104 10Q196 12 185 94Q124 87 94 56Q72 96 17 107Z',hair)+
    (cap?rect(18,5,166,68,coat,34)+rect(2,53,198,24,coat,12)+dot(101,36,13,paper):'')+
    (index%3===2?group(path('M38 126H90V157H38ZM112 126H164V157H112ZM90 135H112')):'')+
    dot(49,166,8,'#ed8666')+dot(153,166,8,'#ed8666'));
  add('body',rect(3,0,206,314,coat,54)+path('M55 0L106 90L157 0Z',paper)+
    path('M85 0L106 46L127 0Z',ink)+place(group(themesPick(badge)),115,85,.72)+rect(37,174,138,7,ink));
  add('neck',rect(6,0,66,126,skin,32));
  add('waist',rect(8,0,186,154,pants,49));
  add('foot',rect(3,5,113,56,ink,24)+rect(6,48,106,12,paper));
  for(const key of ['thigh','shin','knee','arm-upper','arm-lower']){
    const [,,w,h]=pivots[key];
    add(key,rect(3,1,w-6,h-2,key==='arm-upper'?coat:key==='arm-lower'?skin:pants,Math.min(w/2,44)));
  }
  for(const [i,key] of ['hand','point','wave','palm'].entries()){
    add(key,rect(10,0,57,88,skin,27)+rect(3,28,22,43,skin,11)+
      Array.from({length:4},(_,j)=>rect(12+j*14,55,13,i===1&&j===0?71:i===2?62-j*3:i===3?51:38,skin,6)).join(''));
  }
  for(const state of ['open','blink','happy','concerned','surprised']){
    add('eyes-'+state,[31,93].map(x=>state==='blink'?rect(x-13,24,26,6,ink):
      state==='happy'?group(path(`M${x-12} 29q12 -19 24 0`)):
      dot(x,25,state==='surprised'?16:11,paper)+dot(x,25,state==='concerned'?6:8,ink)+dot(x+3,22,2,paper)).join(''),[-62,-124,124,53]);
  }
  for(const [i,state] of ['neutral','happy','concerned','surprised'].entries()){
    const y=[26,21,29,15][i],dy=[0,-4,-12,1][i];
    add('brows-'+state,group(path(`M12 ${y}q14 -8 32 ${dy}M108 ${y}q-14 -8 -32 ${dy}`)),[-60,-153,120,48]);
  }
  for(const [i,state] of ['rest','closed','open','wide','narrow','rounded','tongue','teeth'].entries()){
    const w=[42,33,39,62,20,30,46,52][i],h=[5,4,28,23,20,31,29,17][i];
    add('mouth-'+state,i===0?group(path('M17 15Q37 33 57 15')):
      rect(37-w/2,21-h/2,w,h,ink,h/2)+(i===6?rect(24,24,26,9,coral):i===7?rect(16,16,42,8,paper):''),[-37,-59,74,44]);
  }
  yield {name,frames,art:pages[0],details:pages[1],preview:place(parts.body,22,204)+place(parts.head+place(parts['eyes-open'],39,108)+place(parts['brows-neutral'],41,79)+place(parts['mouth-rest'],64,173),27,0)};
 }
}
function themesPick(name){
 return Object.assign({},...Object.values(themes))[name];
}
