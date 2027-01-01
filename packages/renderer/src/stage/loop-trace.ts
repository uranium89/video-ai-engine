// Normalized scene time keeps the trace seekable at any export frame rate.
export const LOOP_TRACE = `
function drawTrace(PIXI, layer, p, texture, t) {
  const box = new PIXI.Container();
  layer.addChild(box);
  box.position.set(p.x,p.y-42);
  box.scale.set(p.width/800);
  box.alpha = p.opacity;
  box.angle = p.rotation;
  const mint = 0x56f2da, gold = 0xffc567, white = 0xe9f4ff;
  function shape() { return box.addChild(new PIXI.Graphics()); }
  function rect(x,y,w,h,r,color,alpha=1) {
    return shape().roundRect(x,y,w,h,r).fill({color,alpha});
  }
  function label(text,x,y,size,fill,anchor=0) {
    const item = new PIXI.Text({text,style:{fontFamily:'Menlo, monospace',fontSize:size,fontWeight:'bold',fill}});
    item.anchor.set(anchor,0.5);
    item.position.set(x,y);
    box.addChild(item);
    return item;
  }
  shape().ellipse(0,349,750,52).fill({color:0x030919,alpha:0.55});
  for(let i=5;i>0;i--) rect(-545-i*12,-324-i*12,1090+i*24,648+i*24,40,mint,0.02);
  rect(-545,-324,1090,648,32,0x101930).stroke({color:0x90b4e3,width:5});
  rect(-518,-296,1036,590,16,0x061328);
  rect(-518,-296,1036,78,15,0x1c3050);
  const icon = box.addChild(new PIXI.Sprite(texture));
  icon.position.set(-492,-284);
  icon.width=icon.height=54;
  label('loop.py',-424,-257,27,white);
  label(t<0.075?'1:59 AM':'2:00 AM',470,-257,39,gold,1);
  shape().poly([-546,309,546,309,649,360,-649,360]).fill(0x94aed5);
  rect(-649,355,1298,22,11,0x405880);
  rect(-108,350,216,13,6,0x203454);
  for(let i=-10;i<=10;i++) rect(i*48-20,321,40,13,4,0x314569);
  const lines=['n = 0','while True:','    n += 1'];
  const elapsed=Math.max(0,t-0.4);
  const cycles=elapsed*2+elapsed*elapsed*15;
  const active=cycles%1<0.5?1:2;
  let count=Math.floor(Math.max(0,t-0.16)*120);
  lines.forEach((line,i)=>{
    const y=-138+i*90;
    if(t>=0.4 && active===i) rect(-486,y-35,548,70,12,mint,0.14);
    label('0'+(i+1),-464,y,26,0x7288aa);
    const typed=label(line.slice(0,count),-376,y,43,i===1?mint:white);
    if(t<0.4 && count<=line.length && (i===0 || count>0)) rect(-370+typed.width,y-25,5,50,0,gold);
    count=Math.max(0,count-line.length);
  });
  if(t<0.4) return;
  label('n = '+Math.floor(cycles+0.5),-375,195,36,gold);
  // Corresponding samples on the loop and the hook share one continuous stroke.
  const u = Math.min(1,Math.max(0,(t-0.79)/0.13));
  const morph = u*u*(3-2*u);
  const start=-Math.PI/2;
  const end=start+Math.PI*2*Math.min(0.96,elapsed*7);
  const point=(a,r=136)=>[278+r*Math.cos(a),5+r*Math.sin(a)];
  const stroke = shape();
  for (let i=0;i<=80;i++) {
    const v=i/80;
    const [ax,ay]=point(start+v*(end-start));
    const angle=Math.PI+Math.min(1,v/0.8)*Math.PI*1.5;
    const bx=278+83*Math.cos(angle);
    const by=v<=0.8 ? -56+83*Math.sin(angle) : 27+230*(v-0.8);
    const x=ax+(bx-ax)*morph, y=ay+(by-ay)*morph;
    if (i===0) stroke.moveTo(x,y);
    else stroke.lineTo(x,y);
  }
  stroke.stroke({width:12+10*morph,color:mint,cap:'round',join:'round'});
  const [x,y]=point(end);
  shape().poly([x-23*Math.sin(end),y+23*Math.cos(end),...point(end-0.1,113),...point(end-0.1,159)]).fill(mint).alpha=1-morph;
  const [dotX,dotY] = point(start+cycles*2*Math.PI);
  shape().circle(dotX+(278-dotX)*morph,dotY+(128-dotY)*morph,15).fill(gold);
  label('LOOP',278,5,38,white,0.5).alpha=Math.max(0,1-3*morph);
}
`;
