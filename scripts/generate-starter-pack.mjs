import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Deterministic original starter pack generator for Milestone M2 (Issue 016).
 * Generates editorial-flat cutout sprites (presenter-a & presenter-b), 4 expressions,
 * blink eyes, 8 mouth states, 6 backgrounds, 12 motion presets, and 6 camera presets.
 * Marked `original-m2-starter-draft` pending final owner art-style approval.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeWithDir(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

function setPx(buf, w, h, x, y, r, g, b, a = 255) {
  if (x < 0 || x >= w || y < 0 || y >= h) return;
  const idx = (y * w + x) * 4;
  buf[idx] = r;
  buf[idx + 1] = g;
  buf[idx + 2] = b;
  buf[idx + 3] = a;
}

function drawRoundedCapsule(w, h, colorRgb, outlineRgb) {
  const buf = Buffer.alloc(w * h * 4);
  const cx = w / 2;
  const rx = w * 0.4;
  const topY = rx;
  const botY = h - rx;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cy = Math.max(topY, Math.min(botY, y));
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rx) {
        const rgb = d >= rx - 2.5 ? outlineRgb : colorRgb;
        setPx(buf, w, h, x, y, rgb[0], rgb[1], rgb[2], 255);
      }
    }
  }
  return encodePngRgba(w, h, buf);
}

function drawFullCharacterPreview(skin, w, h) {
  const buf = Buffer.alloc(w * h * 4);
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / (w * 0.5);
      const headCy = h * 0.16;
      const headR = w * 0.175;
      const hDist = Math.hypot(x - cx, y - headCy);
      if (hDist <= headR) {
        // Hair cap
        if (y < headCy - headR * 0.25) {
          setPx(buf, w, h, x, y, ...skin.hair, 255);
          continue;
        }
        const leftEye = Math.hypot(x - (cx - w * 0.055), y - (headCy - 6)) <= Math.max(3, w * 0.014);
        const rightEye = Math.hypot(x - (cx + w * 0.055), y - (headCy - 6)) <= Math.max(3, w * 0.014);
        const smile =
          Math.abs(x - cx) <= w * 0.045 &&
          y >= headCy + h * 0.022 &&
          y <= headCy + h * 0.032;
        if (leftEye || rightEye || smile) {
          setPx(buf, w, h, x, y, 22, 30, 46, 255);
        } else if (hDist >= headR - 3) {
          setPx(buf, w, h, x, y, ...skin.outline, 255);
        } else {
          setPx(buf, w, h, x, y, ...skin.skin, 255);
        }
        continue;
      }
      if (ny >= 0.25 && ny <= 0.30 && Math.abs(dx) <= 0.11) {
        setPx(buf, w, h, x, y, ...skin.skinShade, 255);
        continue;
      }
      if (ny >= 0.29 && ny <= 0.65) {
        const shoulderT = Math.min(1, (ny - 0.29) / 0.08);
        const halfW = 0.24 + shoulderT * 0.30 - Math.max(0, ny - 0.5) * 0.18;
        if (Math.abs(dx) <= halfW) {
          const isShirt = ny < 0.43 && Math.abs(dx) < (0.43 - ny) * 0.9;
          const isAccent = ny >= 0.32 && ny <= 0.49 && Math.abs(dx) < 0.038;
          if (isAccent) {
            setPx(buf, w, h, x, y, ...skin.accent, 255);
          } else if (isShirt) {
            setPx(buf, w, h, x, y, 241, 245, 249, 255);
          } else if (Math.abs(dx) >= halfW - 0.02) {
            setPx(buf, w, h, x, y, ...skin.outline, 255);
          } else {
            setPx(buf, w, h, x, y, ...skin.jacket, 255);
          }
          continue;
        }
      }
      if (ny > 0.65 && ny <= 0.96) {
        const isLeftLeg = dx >= -0.34 && dx <= -0.06;
        const isRightLeg = dx >= 0.06 && dx <= 0.34;
        if (isLeftLeg || isRightLeg) {
          setPx(buf, w, h, x, y, ...skin.pants, 255);
          continue;
        }
      }
      if (ny > 0.95 && ny <= 0.995) {
        const isLeftShoe = dx >= -0.40 && dx <= -0.04;
        const isRightShoe = dx >= 0.04 && dx <= 0.40;
        if (isLeftShoe || isRightShoe) {
          setPx(buf, w, h, x, y, ...skin.outline, 255);
        }
      }
    }
  }
  return encodePngRgba(w, h, buf);
}

function drawMouthSprite(state, w = 96, h = 48) {
  const buf = Buffer.alloc(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      let hit = false;
      let color = [52, 24, 32];
      switch (state) {
        case 'rest':
          hit = Math.abs(dx) <= 18 && Math.abs(dy) <= 2;
          break;
        case 'closed':
          hit = Math.abs(dx) <= 16 && Math.abs(dy - 2) <= 2.5;
          break;
        case 'open':
          hit = (dx * dx) / (18 * 18) + (dy * dy) / (14 * 14) <= 1;
          break;
        case 'wide':
          hit = (dx * dx) / (26 * 26) + (dy * dy) / (9 * 9) <= 1;
          break;
        case 'narrow':
          hit = (dx * dx) / (11 * 11) + (dy * dy) / (10 * 10) <= 1;
          break;
        case 'rounded':
          hit = Math.hypot(dx, dy) <= 12;
          break;
        case 'tongue':
          hit = (dx * dx) / (18 * 18) + (dy * dy) / (12 * 12) <= 1;
          if (hit && dy > 2) color = [225, 112, 128];
          break;
        case 'teeth':
          hit = Math.abs(dx) <= 20 && Math.abs(dy) <= 8;
          if (hit && dy < 0 && Math.abs(dx) <= 16) color = [245, 248, 252];
          break;
      }
      if (hit) setPx(buf, w, h, x, y, color[0], color[1], color[2], 255);
    }
  }
  return encodePngRgba(w, h, buf);
}

function drawEyeSprite(blink, w = 128, h = 40) {
  const buf = Buffer.alloc(w * h * 4);
  const cy = h / 2;
  for (const cx of [w * 0.3, w * 0.7]) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (blink) {
          if (Math.abs(x - cx) <= 11 && Math.abs(y - cy) <= 2) {
            setPx(buf, w, h, x, y, 22, 30, 46, 255);
          }
        } else if (Math.hypot(x - cx, y - cy) <= 9) {
          setPx(buf, w, h, x, y, 22, 30, 46, 255);
        }
      }
    }
  }
  return encodePngRgba(w, h, buf);
}

function drawBackground(theme, w = 1920, h = 1080) {
  const buf = Buffer.alloc(w * h * 4);
  const palettes = {
    studio: { top: [15, 23, 42], bot: [30, 48, 78], line: [71, 108, 158], grid: false },
    office: { top: [26, 36, 52], bot: [44, 58, 78], line: [94, 118, 148], grid: false },
    classroom: { top: [20, 42, 38], bot: [30, 62, 54], line: [92, 148, 128], grid: false },
    city: { top: [14, 18, 38], bot: [38, 36, 68], line: [120, 96, 178], grid: false },
    'abstract-tech': { top: [8, 22, 36], bot: [16, 46, 68], line: [34, 197, 238], grid: true },
    'finance-grid': { top: [10, 18, 30], bot: [18, 32, 52], line: [56, 189, 248], grid: true },
  };
  const pal = palettes[theme];
  for (let y = 0; y < h; y++) {
    const ty = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      let r = Math.round(pal.top[0] + (pal.bot[0] - pal.top[0]) * ty);
      let g = Math.round(pal.top[1] + (pal.bot[1] - pal.top[1]) * ty);
      let b = Math.round(pal.top[2] + (pal.bot[2] - pal.top[2]) * ty);
      if (pal.grid && (x % 160 === 0 || y % 120 === 0)) {
        r += 20;
        g += 32;
        b += 48;
      } else if (pal.grid && (x % 40 === 0 || y % 30 === 0)) {
        r += 6;
        g += 10;
        b += 16;
      }
      if (Math.abs(y - 960) <= 1) {
        r = pal.line[0];
        g = pal.line[1];
        b = pal.line[2];
      }
      const idx = (y * w + x) * 4;
      buf[idx] = Math.min(255, r);
      buf[idx + 1] = Math.min(255, g);
      buf[idx + 2] = Math.min(255, b);
      buf[idx + 3] = 255;
    }
  }
  return encodePngRgba(w, h, buf);
}

const packRoot = resolve('packs/starter');

const skins = [
  {
    id: 'presenter-a',
    tags: ['presenter', 'human', 'editorial', 'navy'],
    skin: [236, 200, 170],
    skinShade: [220, 182, 152],
    hair: [32, 36, 48],
    jacket: [37, 78, 146],
    accent: [56, 189, 248],
    pants: [30, 41, 59],
    outline: [15, 23, 42],
  },
  {
    id: 'presenter-b',
    tags: ['presenter', 'human', 'editorial', 'teal'],
    skin: [212, 168, 134],
    skinShade: [192, 148, 114],
    hair: [54, 34, 26],
    jacket: [15, 118, 110],
    accent: [251, 191, 36],
    pants: [38, 46, 62],
    outline: [18, 24, 36],
  },
];

const expressions = ['neutral', 'happy', 'concerned', 'surprised'];
const mouths = ['rest', 'open', 'wide', 'narrow', 'rounded', 'tongue', 'teeth', 'closed'];
const backgrounds = ['studio', 'office', 'classroom', 'city', 'abstract-tech', 'finance-grid'];
const motions = [
  'idle',
  'talk',
  'listen',
  'point-left',
  'point-right',
  'nod',
  'shake-head',
  'wave',
  'think',
  'surprised',
  'walk-in-place',
  'sit',
];
const cameras = ['static', 'slow-push', 'pull-back', 'pan-left', 'pan-right', 'follow-target'];

writeWithDir(
  join(packRoot, 'rights/approval.txt'),
  [
    'Original M2 Starter Pack Draft',
    'Date: 2026-12-30',
    'Origin: Procedurally generated original editorial-flat cutout sprites via scripts/generate-starter-pack.mjs.',
    'Status: Pending final owner art-style sign-off (Issue 016).',
  ].join('\n') + '\n',
);

const assets = [];

for (const bg of backgrounds) {
  const rel = `source/backgrounds/${bg}.png`;
  writeWithDir(join(packRoot, rel), drawBackground(bg));
  assets.push({
    id: `starter.${bg}`,
    version: '1.0.0',
    kind: 'background',
    tags: [bg, 'editorial', '16:9'],
    styleFamily: 'editorial-flat',
    source: [rel],
    rightsId: 'original-m2-starter-draft',
    bounds: { width: 1920, height: 1080 },
  });
}

for (const skin of skins) {
  const charDir = `source/characters/${skin.id}`;
  const fullRel = `${charDir}/body.png`;
  const thumbRel = `previews/${skin.id}.png`;
  writeWithDir(join(packRoot, fullRel), drawFullCharacterPreview(skin, 480, 900));
  writeWithDir(join(packRoot, thumbRel), drawFullCharacterPreview(skin, 240, 450));

  const sources = [fullRel];

  // Modular limbs
  const parts = [
    ['arm-upper.png', drawRoundedCapsule(56, 136, skin.jacket, skin.outline)],
    ['arm-lower.png', drawRoundedCapsule(48, 128, skin.jacket, skin.outline)],
    ['hand.png', drawRoundedCapsule(44, 52, skin.skin, skin.outline)],
    ['thigh.png', drawRoundedCapsule(68, 168, skin.pants, skin.outline)],
    ['shin.png', drawRoundedCapsule(60, 162, skin.pants, skin.outline)],
    ['foot.png', drawRoundedCapsule(86, 40, skin.outline, skin.outline)],
    ['eyes-open.png', drawEyeSprite(false)],
    ['eyes-blink.png', drawEyeSprite(true)],
  ];
  for (const [name, buf] of parts) {
    const rel = `${charDir}/${name}`;
    writeWithDir(join(packRoot, rel), buf);
    sources.push(rel);
  }

  for (const m of mouths) {
    const rel = `${charDir}/mouth-${m}.png`;
    writeWithDir(join(packRoot, rel), drawMouthSprite(m));
    sources.push(rel);
  }

  const rigRel = `${charDir}/rig.json`;
  writeWithDir(
    join(packRoot, rigRel),
    JSON.stringify(
      {
        id: skin.id,
        skeleton: 'starter.humanoid@1.0.0',
        expressions,
        mouths,
        blinkStates: ['open', 'blink'],
      },
      null,
      2,
    ) + '\n',
  );
  sources.push(rigRel);

  assets.push({
    id: `starter.${skin.id}`,
    version: '1.0.0',
    kind: 'character',
    tags: skin.tags,
    styleFamily: 'editorial-flat',
    source: sources,
    thumbnail: thumbRel,
    skeleton: 'starter.humanoid@1.0.0',
    rightsId: 'original-m2-starter-draft',
    bounds: { width: 480, height: 900 },
    anchor: { x: 0.5, y: 1 },
  });
}

for (const m of motions) {
  const rel = `source/motions/${m}.json`;
  writeWithDir(
    join(packRoot, rel),
    JSON.stringify(
      {
        id: `starter.${m}`,
        version: '1.0.0',
        skeleton: 'starter.humanoid@1.0.0',
      },
      null,
      2,
    ) + '\n',
  );
  assets.push({
    id: `starter.${m}`,
    version: '1.0.0',
    kind: 'motion',
    tags: [m, 'preset', 'humanoid'],
    styleFamily: 'editorial-flat',
    source: [rel],
    skeleton: 'starter.humanoid@1.0.0',
    rightsId: 'original-m2-starter-draft',
  });
}

for (const c of cameras) {
  const rel = `source/effects/camera-${c}.json`;
  writeWithDir(
    join(packRoot, rel),
    JSON.stringify(
      {
        id: `starter.camera-${c}`,
        version: '1.0.0',
        preset: c,
      },
      null,
      2,
    ) + '\n',
  );
  assets.push({
    id: `starter.camera-${c}`,
    version: '1.0.0',
    kind: 'effect',
    tags: ['camera', c],
    styleFamily: 'editorial-flat',
    source: [rel],
    rightsId: 'original-m2-starter-draft',
  });
}

const propsCatalog = [
  { name: 'laptop', tags: ['tech', 'device', 'work'], color: [37, 99, 235], accent: [226, 232, 240], shape: 'laptop' },
  { name: 'phone', tags: ['tech', 'device', 'mobile'], color: [15, 118, 110], accent: [204, 251, 241], shape: 'phone' },
  { name: 'desk', tags: ['office', 'furniture'], color: [120, 53, 15], accent: [217, 119, 6], shape: 'desk' },
  { name: 'chair', tags: ['office', 'furniture'], color: [51, 65, 85], accent: [148, 163, 184], shape: 'chair' },
  { name: 'book', tags: ['education', 'reading'], color: [180, 83, 9], accent: [254, 243, 199], shape: 'book' },
  { name: 'board', tags: ['education', 'presentation'], color: [30, 41, 59], accent: [226, 232, 240], shape: 'board' },
  { name: 'coin', tags: ['finance', 'money'], color: [202, 138, 4], accent: [254, 240, 138], shape: 'coin' },
  { name: 'wallet', tags: ['finance', 'money'], color: [109, 40, 217], accent: [221, 214, 254], shape: 'wallet' },
  { name: 'graph-panel', tags: ['finance', 'data', 'chart'], color: [15, 23, 42], accent: [56, 189, 248], shape: 'graph' },
  { name: 'document', tags: ['office', 'paper', 'contract'], color: [71, 85, 105], accent: [248, 250, 252], shape: 'document' },
  { name: 'arrow', tags: ['ui', 'direction', 'flow'], color: [14, 165, 233], accent: [224, 242, 254], shape: 'arrow' },
  { name: 'light-bulb', tags: ['idea', 'science', 'insight'], color: [234, 179, 8], accent: [254, 249, 195], shape: 'bulb' },
  { name: 'cloud', tags: ['tech', 'infrastructure'], color: [56, 189, 248], accent: [240, 249, 255], shape: 'cloud' },
  { name: 'server', tags: ['tech', 'infrastructure', 'backend'], color: [30, 41, 59], accent: [52, 211, 153], shape: 'server' },
  { name: 'shield', tags: ['security', 'trust'], color: [22, 163, 74], accent: [220, 252, 231], shape: 'shield' },
  { name: 'database', tags: ['tech', 'data', 'storage'], color: [79, 70, 229], accent: [224, 231, 255], shape: 'database' },
  { name: 'magnifier', tags: ['search', 'analysis'], color: [2, 132, 199], accent: [224, 242, 254], shape: 'magnifier' },
  { name: 'clock', tags: ['time', 'schedule'], color: [51, 65, 85], accent: [248, 250, 252], shape: 'clock' },
  { name: 'globe', tags: ['world', 'network'], color: [13, 148, 136], accent: [204, 251, 241], shape: 'globe' },
  { name: 'pointer', tags: ['ui', 'highlight'], color: [225, 29, 72], accent: [255, 228, 230], shape: 'pointer' },
];

function fillRect(buf, w, h, x0, y0, x1, y1, rgb) {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x1)); x++) {
      setPx(buf, w, h, x, y, rgb[0], rgb[1], rgb[2], 255);
    }
  }
}

function fillCircle(buf, w, h, cx, cy, r, rgb) {
  const r2 = r * r;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        setPx(buf, w, h, x, y, rgb[0], rgb[1], rgb[2], 255);
      }
    }
  }
}

function drawPropIcon(spec, size = 160) {
  const buf = Buffer.alloc(size * size * 4);
  const dark = [15, 23, 42];
  const { color, accent, shape } = spec;

  // Soft badge disc background for consistent visual weight across all 20 props.
  fillCircle(buf, size, size, size / 2, size / 2, size * 0.44, dark);
  fillCircle(buf, size, size, size / 2, size / 2, size * 0.41, color);

  switch (shape) {
    case 'laptop':
      fillRect(buf, size, size, 38, 50, 122, 102, accent);
      fillRect(buf, size, size, 44, 56, 116, 96, dark);
      fillRect(buf, size, size, 28, 104, 132, 114, accent);
      break;
    case 'phone':
      fillRect(buf, size, size, 56, 36, 104, 124, accent);
      fillRect(buf, size, size, 62, 44, 98, 112, dark);
      fillCircle(buf, size, size, 80, 118, 3, dark);
      break;
    case 'desk':
      fillRect(buf, size, size, 34, 68, 126, 80, accent);
      fillRect(buf, size, size, 42, 80, 52, 118, accent);
      fillRect(buf, size, size, 108, 80, 118, 118, accent);
      break;
    case 'chair':
      fillRect(buf, size, size, 54, 42, 66, 92, accent);
      fillRect(buf, size, size, 54, 82, 106, 92, accent);
      fillRect(buf, size, size, 56, 92, 64, 120, accent);
      fillRect(buf, size, size, 96, 92, 104, 120, accent);
      break;
    case 'book':
      fillRect(buf, size, size, 44, 44, 116, 116, accent);
      fillRect(buf, size, size, 44, 44, 56, 116, dark);
      fillRect(buf, size, size, 64, 60, 108, 66, dark);
      fillRect(buf, size, size, 64, 74, 100, 80, dark);
      break;
    case 'board':
      fillRect(buf, size, size, 36, 46, 124, 104, accent);
      fillRect(buf, size, size, 42, 52, 118, 98, dark);
      fillRect(buf, size, size, 76, 104, 84, 120, accent);
      break;
    case 'coin':
      fillCircle(buf, size, size, 80, 80, 38, accent);
      fillCircle(buf, size, size, 80, 80, 29, color);
      fillRect(buf, size, size, 76, 58, 84, 102, accent);
      break;
    case 'wallet':
      fillRect(buf, size, size, 40, 56, 120, 110, accent);
      fillRect(buf, size, size, 92, 74, 122, 92, dark);
      fillCircle(buf, size, size, 104, 83, 4, accent);
      break;
    case 'graph':
      fillRect(buf, size, size, 40, 48, 120, 114, accent);
      fillRect(buf, size, size, 46, 54, 114, 108, dark);
      fillRect(buf, size, size, 52, 86, 64, 104, accent);
      fillRect(buf, size, size, 72, 72, 84, 104, accent);
      fillRect(buf, size, size, 92, 58, 104, 104, accent);
      break;
    case 'document':
      fillRect(buf, size, size, 48, 38, 112, 122, accent);
      fillRect(buf, size, size, 58, 56, 102, 62, dark);
      fillRect(buf, size, size, 58, 72, 102, 78, dark);
      fillRect(buf, size, size, 58, 88, 90, 94, dark);
      break;
    case 'arrow':
      fillRect(buf, size, size, 42, 72, 94, 88, accent);
      for (let i = 0; i < 28; i++) {
        fillRect(buf, size, size, 88 + i, 52 + i, 94 + i, 108 - i, accent);
      }
      break;
    case 'bulb':
      fillCircle(buf, size, size, 80, 68, 26, accent);
      fillRect(buf, size, size, 68, 92, 92, 108, accent);
      fillRect(buf, size, size, 72, 110, 88, 118, dark);
      break;
    case 'cloud':
      fillCircle(buf, size, size, 62, 84, 18, accent);
      fillCircle(buf, size, size, 82, 72, 22, accent);
      fillCircle(buf, size, size, 100, 84, 16, accent);
      fillRect(buf, size, size, 60, 84, 102, 102, accent);
      break;
    case 'server':
      fillRect(buf, size, size, 44, 44, 116, 62, accent);
      fillRect(buf, size, size, 44, 70, 116, 88, accent);
      fillRect(buf, size, size, 44, 96, 116, 114, accent);
      fillCircle(buf, size, size, 104, 53, 4, dark);
      fillCircle(buf, size, size, 104, 79, 4, dark);
      fillCircle(buf, size, size, 104, 105, 4, dark);
      break;
    case 'shield':
      fillRect(buf, size, size, 52, 46, 108, 86, accent);
      for (let i = 0; i < 28; i++) {
        fillRect(buf, size, size, 52 + i, 86 + i, 108 - i, 88 + i, accent);
      }
      fillRect(buf, size, size, 76, 60, 84, 92, dark);
      break;
    case 'database':
      fillRect(buf, size, size, 48, 52, 112, 108, accent);
      fillCircle(buf, size, size, 80, 52, 14, accent);
      fillRect(buf, size, size, 48, 68, 112, 74, dark);
      fillRect(buf, size, size, 48, 88, 112, 94, dark);
      break;
    case 'magnifier':
      fillCircle(buf, size, size, 72, 70, 24, accent);
      fillCircle(buf, size, size, 72, 70, 16, dark);
      for (let i = 0; i < 24; i++) {
        fillRect(buf, size, size, 86 + i, 86 + i, 96 + i, 96 + i, accent);
      }
      break;
    case 'clock':
      fillCircle(buf, size, size, 80, 80, 34, accent);
      fillCircle(buf, size, size, 80, 80, 28, dark);
      fillRect(buf, size, size, 78, 58, 82, 82, accent);
      fillRect(buf, size, size, 78, 78, 98, 82, accent);
      break;
    case 'globe':
      fillCircle(buf, size, size, 80, 80, 34, accent);
      fillRect(buf, size, size, 78, 46, 82, 114, dark);
      fillRect(buf, size, size, 46, 78, 114, 82, dark);
      fillRect(buf, size, size, 54, 62, 106, 66, dark);
      fillRect(buf, size, size, 54, 94, 106, 98, dark);
      break;
    case 'pointer':
    default:
      for (let i = 0; i < 40; i++) {
        fillRect(buf, size, size, 58, 44 + i, 58 + i * 0.75 + 8, 48 + i, accent);
      }
      fillRect(buf, size, size, 66, 84, 78, 116, accent);
      break;
  }

  return encodePngRgba(size, size, buf);
}

for (const prop of propsCatalog) {
  const rel = `source/props/${prop.name}.png`;
  writeWithDir(join(packRoot, rel), drawPropIcon(prop, 160));
  assets.push({
    id: `starter.prop-${prop.name}`,
    version: '1.0.0',
    kind: 'prop',
    tags: [prop.name, 'prop', 'icon', ...prop.tags],
    styleFamily: 'editorial-flat',
    source: [rel],
    rightsId: 'original-m2-starter-draft',
    bounds: { width: 160, height: 160 },
    anchor: { x: 0.5, y: 0.5 },
  });
}

const packManifest = {
  schemaVersion: 1,
  id: 'starter',
  version: '1.0.0',
  dependencies: [],
  assets,
  rights: [
    {
      id: 'original-m2-starter-draft',
      origin: 'original',
      creator: 'video-ai-engine starter pack generator (pending owner review)',
      license: 'LicenseRef-OwnerDraftReview',
      proof: 'rights/approval.txt',
      commercialVideo: true,
      redistributeSource: false,
      redistributeRuntime: false,
      attribution: '',
    },
  ],
};

writeWithDir(join(packRoot, 'pack.json'), `${JSON.stringify(packManifest, null, 2)}\n`);
console.log(`Generated starter pack source at ${packRoot} (${assets.length} assets).`);
