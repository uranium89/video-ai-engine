import {themes,paper,gold,sea,coral,blue,rect,dot,path,place,group} from './art.mjs';

const symbols=Object.assign({},...Object.values(themes));
const icon=(name,x,y,s)=>place(group(symbols[name]),x,y,s);
// Contexts use separate silhouettes and leave a clear area for the subject.
const contexts={
  monitor:[group(rect(41,68,18,19,blue)+rect(23,85,54,8,sea)+rect(5,7,90,67,blue,8)+rect(11,13,78,55,paper)),23,14,.53],
  report:[group(rect(16,6,68,88,paper)+rect(26,13,48,6,sea)+path('M27 76H73M27 84H58')),24,21,.52],
  location:[group(path('M50 95Q9 55 15 33A36 32 0 0 1 85 33Q91 55 50 95Z',coral)+dot(50,37,29,paper)),26,13,.48],
  award:[group(path('M26 50L12 91L32 84L42 94L56 58L70 94L78 83L94 89L74 43Z',coral)+dot(50,40,35,gold)+dot(50,40,29,paper)),25,15,.5],
  message:[group(path('M16 8H84Q95 8 95 19V66Q95 77 84 77H49L22 94V77H16Q5 77 5 66V19Q5 8 16 8Z',paper)),18,10,.64],
  search:[group(path('M55 65L83 93L94 82L66 54Z',gold)+dot(40,40,35,sea)+dot(40,40,29,paper)),15,15,.5],
};
export const locations={
  'data-center':'tech chip router network','robotics-lab':'tech robot terminal battery','broadcast':'tech camera headset wifi',
  'exchange':'finance rise fall cash','treasury':'finance safe bag gem','checkout':'finance receipt calculator card',
  'observatory':'science planet telescope moon','chemistry':'science flask molecule testtube','launchpad':'science rocket planet atom',
  'clinic':'health aid pulse heart','pharmacy':'health pill thermometer mask','research':'health dna microscope brain',
  'forest':'nature tree leaf sprout','coast':'nature fish ship sun','power-station':'nature wind solar bolt',
  'airport':'transport plane tower pin','harbor':'transport ship parcel truck','station':'transport train traffic road',
  'village':'society house shop tree','ancient-city':'society pyramid scroll crown','campus':'society bank cap tower',
  'workshop':'work pencil folder checklist','cafe':'work coffee chat shop','boardroom':'work briefcase target calendar',
  'analytics':'diagram rise pie distribution','strategy':'diagram funnel hierarchy loop','planning':'diagram timeline fork venn',
  'mindfulness':'emotion leaf moon happy','newsroom':'emotion megaphone alert chat','celebration':'emotion spark trophy burst',
};
function background(name,index) {
  const [theme,a,b,c]=locations[name].split(' ');
  const accent=[sea,gold,blue,coral][index%4];
  const outdoor=['nature','transport','society'].includes(theme);
  const hue=[215,236,200,176,185,218,255,200,225,279][Math.floor(index/3)];
  const tone=(l)=>`hsl(${hue},46%,${l}%)`;
  let body=`<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${tone(12)}"/><stop offset="1" stop-color="${tone(32)}"/></linearGradient></defs>`+rect(0,0,1600,900,'url(#sky)',0);
  if(outdoor) {
    body+=dot(1490,135,65,accent);
    for(let i=0;i<15;i++){
      const h=80+(i*137+index*73)%240;
      if(theme==='nature') body+=dot(i*130,820,h,'#1c5260');
      else {
        body+=rect(i*116,750-h,110,h,tone(19));
        for(let k=0;k<4;k++) body+=rect(i*116+12+k*24,770-h,12,16,tone(33));
      }
    }
    body+=path('M0 705Q530 620 920 720T1600 665V900H0Z',theme==='transport'?tone(16):'#116368');
    if(theme==='transport') for(let i=0;i<16;i++) body+=rect(i*110,830,55,6,paper);
    body+=icon(a,15,510,2.1)+icon(b,1360,480,2.4)+icon(c,1090,630,1.25);
  } else {
    body+=rect(0,744,1600,156,tone(14),0);
    if(theme==='science' || theme==='emotion'){
      for(let i=0;i<80;i++) body+=dot(i*397%1600,i*i*13%740,1+i%3,tone(42));
      body+=`<g opacity=".45">${dot(70,310,204,tone(26))+dot(1550,590,210,tone(32))}</g>`;
    }
    for(const x of [0,1380]){
      if(theme==='tech'){
        for(let i=0;i<7;i++) body+=rect(x+8,120+i*86,197,74,tone(14))+rect(x+20,138+i*86,90,6,tone(33))+dot(x+177,143+i*86,6,accent);
      } else if(theme==='health'){
        body+=rect(x,170,214,560,tone(33))+rect(x+10,180,194,335,tone(20))+rect(x+20,545,174,165,tone(24));
        body+=rect(x+80,568,54,9,paper);
      } else if(theme==='finance' || theme==='diagram'){
        for(let i=0;i<6;i++){
          const h=80+((index+1)*(i+2)*59)%440;
          body+=rect(x+36*i,733-h,28,h,tone(35));
        }
      } else if(theme==='work'){
        body+=rect(x,112,214,434,tone(15))+rect(x+14,126,186,406,tone(39));
        body+=rect(x+103,126,7,406,tone(16))+rect(x+10,307,190,7,tone(16));
        body+=rect(x,655,220,87,tone(16))+rect(x,650,220,13,gold);
      }
      const y=theme==='work'?492:index%3===0?180:365;
      body+=`<g opacity=".72">${icon(x?b:a,x+32,y,1.47)}</g>`;
    }
    body+=icon(c,1460,750,1.1);
  }
  return body+rect(680,29,240,5,accent);
}
export function* illustrations(){
  for(const [theme,items] of Object.entries(themes)){
    const names=Object.keys(items);
    for(const name of names) yield [name,'prop',[theme,name],group(items[name])];
    // Three different subjects per context and topic.
    for(const [i,[context,[frame,x,y,s]]] of Object.entries(contexts).entries()){
      for(const offset of [0,4,8]){
        const subject=names[(i+offset)%names.length];
        yield [subject+'-'+context,'prop',[theme,subject,context],frame+icon(subject,x,y,s)];
      }
    }
  }
  for(const [i,name] of Object.keys(locations).entries()){
    yield [name,'background',[name,...locations[name].split(' ')],background(name,i)];
  }
}
