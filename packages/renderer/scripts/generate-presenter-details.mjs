/**
 * Author the pivot-dependent parts of the approved presenters as 3x vector cutouts.
 * Run from the repo root. The ChatGPT art plates stay intact as separate textures.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

function drawDetails(b) {
  const sheet = document.createElement('canvas');
  sheet.width = 1800;
  sheet.height = 1560;
  const c = sheet.getContext('2d');
  const frames = {};
  const ink = b ? '#321d20' : '#191a2d';
  const skin = b ? '#e78950' : '#ffa762';
  const shadow = b ? '#ac522e' : '#d16d39';
  const pants = b ? '#ffe9c7' : '#546688';
  const shade = b ? '#dbb580' : '#35446a';
  const seam = b ? '#704633' : '#1a2540';
  const lip = b ? '#7f3024' : '#552619';
  const paper = '#fff0d6';

  // Anchors are local to the named bone. Extra border avoids texture bleeding.
  let x = 0, y = 0, row = 0;
  function frame(key, left, top, w, h, draw) {
    const width = w * 3, height = h * 3;
    if (x + width > sheet.width) { x = 0; y += row; row = 0; }
    if (y + height > sheet.height) throw new Error('Detail atlas overflow');
    frames[key] = [1, x, y, width, height, left, top, w, h];
    c.save();
    c.setTransform(3, 0, 0, 3, x - left * 3, y - top * 3);
    c.lineJoin = c.lineCap = 'round';
    draw();
    c.restore();
    x += width + 6;
    row = Math.max(row, height + 6);
  }
  function path(d, fill, stroke, width = 1.6) {
    const shape = new Path2D(d);
    if (fill) { c.fillStyle = fill; c.fill(shape); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(shape); }
    return shape;
  }
  function dot(cx, cy, r, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(cx,cy,r,0,Math.PI*2);
    c.fill();
  }

  frame('neck', -39,-96,78,126, () => {
    path('M-30 -90H30V-16Q30 -6 32 1Q1 24 -32 1Q-30 -7 -30 -16Z',skin,ink,2);
    path('M-29 -80H29V-40 Q0 -14 -29 -48Z',shadow);
  });

  frame('waist',-101,-93,202,158,()=>{
    path('M-78 -87L78 -87 95 18 85 44 0 55 -85 44 -95 18Z',pants);
    path('M-94 9L-78 -87H78L94 9',null,seam,2);
    path('M-82 -52Q0 -45 82 -52 M-8 -47V14 Q9 10 9 -5V-45', null,shade,2);
    dot(0,-35,5,seam);
    dot(0,-35,3.7,shade);
  });

  // Draw the screen-right side in bone coordinates, with overlapping knee and elbow joints.
  frame('thigh', -57,-48,116,232,()=>{
    path(b ? 'M-47 -26 Q-10 -58 42 -30 Q50 -16 52 134L51 171 Q0 186 -46 164Z' :
      'M-47 -24 Q0 -56 42 -30 Q53 6 37 160Q0 188 -34 158Z',pants);
    path('M-46 -20L-6 -15L-37 41Z',shade);
    path(b ? 'M44 -21Q52 6 52 155M-47 14L-46 153' :
      'M45 -20Q51 4 37 144M-45 29L-35 140',null,seam,2);
  });
  frame('shin',-57,-37,124,204,()=>{
    if (b) {
      path('M-46 -22L51 -25L62 125Q5 139 -49 125Z',pants);
      path('M-42 -18L-44 123L-23 120Z',shade);
      path('M-46 -5L-49 125Q4 139 62 125L51 -6',null,seam,2);
      path('M-22 130L-19 145H28L25 129',skin,seam);
    } else {
      path('M-35 -27L37 -27L34 123L-31 122Z',pants);
      path('M36 -12L32 120H12Z',shade);
      path('M-35 -7L-31 118 M37 -5L34 119',null,seam,2);
      path('M-23 115L-20 147H28L24 115Z',skin,seam);
      path('M-34 104Q-6 109 36 104L36 125Q0 131 -34 125Z','#657798',seam,2);
    }
  });
  frame('arm-lower',-35,-30,70,164,()=>{
    path('M-27 -6 Q-22 -30 5 -23 Q33 -20 26 17 L17 117Q0 126 -17 114Z',skin,ink,1.8);
    path('M-26 -5L-21 46L-14 106L-16 30L22 20L24 0Z',shadow);
  });
  frame('hand',-39,-15,79,109,()=>{
    path('M-16 -10Q-16 0 -23 12L-31 30Q-34 45 -27 44Q-23 45 -15 27L-16 51L-11 73Q-7 82 0 76Q7 83 11 74Q20 75 20 63Q28 63 26 47L23 23Q16 6 16 -10',skin,ink,1.8);
    path('M-15 28L-8 23L-11 45L-7 72L-14 52Z',shadow);
    path('M0 76L-4 50 M11 74L7 47 M20 63L17 42',null,shadow,1.8);
  });
  frame('wave',-48,-15,90,121,()=>{
    path('M-16 -10Q-17 8 -29 17L-41 32C-45 41 -36 45 -25 34L-20 30L-24 79C-24 88 -14 88 -13 80L-9 48L-6 93C-5 101 5 99 6 91L6 47L12 84C14 92 24 90 23 82L18 44L27 69C31 76 39 71 36 63L26 29Q18 7 16 -10',skin,ink,1.8);
    path('M-21 27Q-8 28 -7 13 M-11 38Q7 41 18 35',null,shadow,1.8);
    path('M-16 1Q-11 11 5 10Q-1 19 -16 11Z',shadow);
  });
  // Upturned hand for the open explanatory gesture. Its palm follows the wrist.
  frame('palm',-36,-15,86,112,()=>{
    path('M-16 -10Q-15 0 -18 15Q-24 39 -11 58L6 79Q14 87 19 78Q26 79 28 72Q35 72 33 64L17 33L18 27L36 46C45 53 49 44 43 36L30 18Q18 2 16 -10',skin,ink,1.8);
    path('M-16 7Q-8 20 -11 29Q-13 36 -5 56Q-20 42 -16 7Z',shadow);
    path('M19 78L0 50 M28 72L8 44 M18 27Q7 21 9 14',null,shadow,1.8);
  });
  frame('knee',-54,-45,114,105,()=>{
    path(b ? 'M-46 25L-45 -12Q-42 -36 -10 -36H21Q48 -36 51 -10L52 25' :
      'M-34 26L-34 -13 Q-33 -32 -6 -33H15Q38 -33 37 -10L36 24',pants,seam,2);
    path(b ? 'M-40 5Q-28 -13 29 -10Q-24 -3 -40 23Z' :
      'M-31 4Q-20 -11 25 -9Q-21 -1 -31 19Z',shade);
  });
  frame('point',-39,-15,80,128,()=>{
    path('M-16 -10L-30 17 Q-36 32 -24 36 L-21 50 Q-16 61 -5 56 L0 55 L5 98 Q6 106 13 105Q20 104 20 98L22 32Q21 19 16 -10',skin,ink,1.8);
    path('M-28 34 Q-18 39 -7 33 M-22 44Q-13 49 -5 44M0 55L1 34',null,shadow,2);
  });

  function pair(draw) {
    for (const side of [-1,1]) {
      c.save();
      c.scale(side,1);
      c.translate(30,0);
      draw();
      c.restore();
    }
  }
  for (const state of ['open','blink','surprised','happy','concerned']) {
    frame('eyes-'+state, -62,-146,124,53,()=> {
      c.translate(0, b ? -119 : -118);
      pair(()=>{
        if (state === 'blink') {
          path('M-15 1Q0 11 19 -2Q9 11 -7 8Z',ink,ink);
          return;
        }
        const wide = state==='surprised';
        if (state==='happy') c.scale(1,0.96);
        if (state==='concerned') c.rotate(0.10);
        const eye = wide ? 'M-18 1C-17 -25 18 -24 18 0C18 22 -18 22 -18 1Z' :
          'M-17 4C-16 -13 7 -19 18 -5Q16 16 -8 11Z';
        const clip=path(eye,paper);
        c.save();
        c.clip(clip);
        dot(-1,0,wide?9:11,'#391f1a');
        dot(-1,0,wide?6:8,'#18131b');
        dot(-4,-5,2.4,'#fffaf2');
        c.restore();
        path(wide ? 'M-18 1C-16 -25 18 -25 18 0Q14 -15 0 -15Q-12 -15 -18 1' :
          b ? 'M-17 5Q-13 -16 11 -10L24 -12L17 -1Q3 -18 -17 5' :
          'M-17 4Q-15 -16 9 -11Q18 -9 19 -2Q0 -18 -17 4',ink,ink,1.4);
      });
    });
  }
  const brows = {
    neutral:'M-21 -3Q17 -10 24 4Q13 -1 -20 5Z',
    happy:'M-21 -8Q11 -20 23 1Q11 -10 -20 0Z',
    concerned:'M-21 -12Q-9 2 19 1L24 9Q-17 10 -21 -3Z',
    surprised:'M-21 -7Q0 -32 23 -4Q2 -17 -19 2Z',
  };
  for (const [key,d] of Object.entries(brows)) {
    frame('brows-'+key,-60,-175,120,48,()=>{
      c.translate(0,-143);
      pair(()=>path(d,ink,ink));
    });
  }

  const mouths = {
    rest:'M-25 -1Q0 9 25 -1Q0 16 -25 -1Z',
    closed:'M-19 4 Q0 -9 19 4 Q0 0 -19 4Z',
    open:'M-18 -6Q-3 -10 18 -6C20 21 -19 21 -18 -6Z',
    wide:'M-31 -8Q0 0 31 -8Q1 30 -31 -8Z',
    narrow:'M-18 -3Q0 -6 18 -3Q3 13 -18 -3Z',
    rounded:'M-10 0C-10 -19 10 -19 10 0C10 20 -10 20 -10 0Z',
    tongue:'M-20 -6Q-3 -9 20 -6Q2 20 -20 -6Z',
    teeth:'M-25 -4Q2 -3 25 -4Q1 15 -25 -4Z',
  };
  for (const [key,d] of Object.entries(mouths)) {
    frame('mouth-'+key, -37,-81,74,44,()=>{
      c.translate(0, b ? -59 : -61);
      const closed = key==='rest'||key==='closed';
      if(b) { c.scale(0.92,1.08); path(d,'#ab4234','#ac4634',5); }
      const clip = path(d,closed ? lip : '#321419',lip,1.7);
      if (closed) return;
      c.save();
      c.clip(clip);
      if (key!=='rounded') {
        const depth=key==='wide'?8:key==='teeth'?14:2;
        path('M-28 -14H28V-6Q0 '+depth+' -28 -6Z',paper);
      }
      if (key==='teeth') path('M-23 1Q0 5 23 1',null,lip,1);
      else {
        c.translate(0,key==='tongue'?-6:0);
        path('M-16 16Q-4 -1 17 10L14 23H-16Z','#c65951');
      }
      c.restore();
    });
  }
  return { frames, png: sheet.toDataURL().split(',')[1] };
}

const plates = {
  a: {
    head: [0,120,60,450,532,-105,-254,202,239],
    body: [0,708,52,392,564,-106,-295,212,315],
    'arm-upper': [0,199,687,228,512,-41,-42,82,192],
    foot: [0,700,810,386,284,-46,-37,118,64],
  },
  b: {
    head: [0,46,66,582,512,-158,-254,288,253],
    body: [0,739,92,402,522,-104,-299,208,281],
    'arm-upper': [0,225,665,189,548,-37,-39,74,189],
    foot: [0,710,790,451,340,-78,-39,111,66],
  },
};
const browser = await chromium.launch({headless:true,chromiumSandbox:true});
try {
  const page = await browser.newPage();
  for (const [name, parts] of Object.entries(plates)) {
    const dir = resolve(import.meta.dirname,'../../../packs/starter-v2/source',name);
    const {frames,png} = await page.evaluate(drawDetails, name === 'b');
    // Leave enough overlap with the neck when the head rotates about its pivot.
    for (const [key, rect] of Object.entries({...parts,...frames})) {
      if (/^(head|eyes-|brows-|mouth-)/.test(key)) rect[6] += 22;
    }
    const details = Buffer.from(png,'base64');
    const hashes = [readFileSync(resolve(dir,'art.png')),details].map(data=>
      createHash('sha256').update(data).digest('hex'));
    const skin = {
      id:'starter.presenter-'+name+'@2.0.0', skeleton:'starter.humanoid@1.0.0',
      textures:hashes, flipFoot:name==='b', frames:{...parts,...frames},
    };
    writeFileSync(resolve(dir,'details.png'),details);
    writeFileSync(resolve(dir,'skin.json'),JSON.stringify(skin,null,2)+'\n');
  }
} finally {
  await browser.close();
}
