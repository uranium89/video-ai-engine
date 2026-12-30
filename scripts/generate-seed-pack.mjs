import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Deterministic zero-dependency PNG encoder (RGBA8) using Node built-in zlib.
 * Generates minimal original geometric test art for Milestone M1 (Issue 011).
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
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawStudioBackground(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const dx = tx - 0.5;
      const dy = ty - 0.35;
      const glow = Math.max(0, 1 - Math.sqrt(dx * dx * 1.8 + dy * dy * 2.4));
      let r = Math.round(14 + ty * 12 + glow * 26);
      let g = Math.round(20 + ty * 18 + glow * 34);
      let b = Math.round(36 + ty * 28 + glow * 52);

      // Subtle horizon line at ground plane y=960
      if (Math.abs(y - 960) <= 1) {
        r = 68;
        g = 96;
        b = 140;
      } else if (y > 960) {
        r = Math.round(r * 0.8);
        g = Math.round(g * 0.82);
        b = Math.round(b * 0.88);
      }

      const idx = (y * width + x) * 4;
      buf[idx] = Math.min(255, r);
      buf[idx + 1] = Math.min(255, g);
      buf[idx + 2] = Math.min(255, b);
      buf[idx + 3] = 255;
    }
  }
  return encodePngRgba(width, height, buf);
}

function drawFinanceGridBackground(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const isMajorGrid = x % 160 === 0 || y % 120 === 0;
      const isMinorGrid = x % 40 === 0 || y % 30 === 0;
      let r = Math.round(10 + ty * 10);
      let g = Math.round(18 + ty * 14);
      let b = Math.round(30 + ty * 20);
      if (isMajorGrid) {
        r += 24;
        g += 36;
        b += 54;
      } else if (isMinorGrid) {
        r += 7;
        g += 11;
        b += 18;
      }
      const idx = (y * width + x) * 4;
      buf[idx] = Math.min(255, r);
      buf[idx + 1] = Math.min(255, g);
      buf[idx + 2] = Math.min(255, b);
      buf[idx + 3] = 255;
    }
  }
  return encodePngRgba(width, height, buf);
}

function drawPresenterPlaceholder(width, height) {
  const buf = Buffer.alloc(width * height * 4); // transparent by default
  const cx = width * 0.5;
  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  };

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / (width * 0.5);

      // Head circle
      const headCy = height * 0.16;
      const headR = width * 0.17;
      const hDist = Math.hypot(x - cx, y - headCy);
      if (hDist <= headR) {
        // Simple face eyes for orientation clarity
        const leftEye = Math.hypot(x - (cx - 26), y - (headCy - 8)) <= 6;
        const rightEye = Math.hypot(x - (cx + 26), y - (headCy - 8)) <= 6;
        const smile =
          Math.abs(x - cx) <= 22 &&
          y >= headCy + 18 &&
          y <= headCy + 26 &&
          Math.hypot(x - cx, y - (headCy + 10)) >= 14;
        if (leftEye || rightEye || smile) {
          setPixel(x, y, 28, 38, 56, 255);
        } else {
          setPixel(x, y, 236, 200, 170, 255);
        }
        continue;
      }

      // Neck
      if (ny >= 0.25 && ny <= 0.30 && Math.abs(dx) <= 0.12) {
        setPixel(x, y, 222, 184, 154, 255);
        continue;
      }

      // Torso jacket (trapezoid with rounded shoulders)
      if (ny >= 0.29 && ny <= 0.65) {
        const shoulderT = Math.min(1, (ny - 0.29) / 0.08);
        const halfW = 0.24 + shoulderT * 0.30 - Math.max(0, ny - 0.5) * 0.2;
        if (Math.abs(dx) <= halfW) {
          // Subtle shirt V at top center
          const isShirt = ny < 0.44 && Math.abs(dx) < (0.44 - ny) * 0.9;
          const isTie = ny >= 0.32 && ny <= 0.48 && Math.abs(dx) < 0.035;
          if (isTie) {
            setPixel(x, y, 56, 189, 248, 255);
          } else if (isShirt) {
            setPixel(x, y, 241, 245, 249, 255);
          } else {
            setPixel(x, y, 40, 82, 148, 255);
          }
          continue;
        }
      }

      // Legs
      if (ny > 0.65 && ny <= 0.96) {
        const isLeftLeg = dx >= -0.34 && dx <= -0.06;
        const isRightLeg = dx >= 0.06 && dx <= 0.34;
        if (isLeftLeg || isRightLeg) {
          setPixel(x, y, 30, 41, 59, 255);
          continue;
        }
      }

      // Shoes at ground anchor y=1.0
      if (ny > 0.95 && ny <= 0.995) {
        const isLeftShoe = dx >= -0.40 && dx <= -0.04;
        const isRightShoe = dx >= 0.04 && dx <= 0.40;
        if (isLeftShoe || isRightShoe) {
          setPixel(x, y, 15, 23, 42, 255);
        }
      }
    }
  }
  return encodePngRgba(width, height, buf);
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function writeWithDir(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

const packRoot = resolve('packs/seed-m1');
const rightsText = [
  'Original M1 Placeholder Seed Art Approval',
  'Date: 2026-12-30',
  'Origin: Procedurally generated original geometric rasters via scripts/generate-seed-pack.mjs.',
  'Status: Test-only placeholder for Milestone M1 vertical slice (Issue 011).',
  'Replace with owner-approved production starter pack art in M2 (Issue 016).',
].join('\n');

const studioPng = drawStudioBackground(1920, 1080);
const financePng = drawFinanceGridBackground(1920, 1080);
const presenterPng = drawPresenterPlaceholder(480, 900);
const presenterThumbPng = drawPresenterPlaceholder(240, 450);

const talkPresetJson = Buffer.from(
  JSON.stringify(
    {
      id: 'starter.talk',
      version: '1.0.0',
      skeleton: 'starter.humanoid@1.0.0',
      loop: 'repeat',
      note: 'M1 placeholder talk bob/breath metadata.',
    },
    null,
    2,
  ),
  'utf8',
);

const cameraStaticJson = Buffer.from(
  JSON.stringify(
    {
      id: 'starter.camera-static',
      version: '1.0.0',
      note: 'M1 static camera preset metadata.',
    },
    null,
    2,
  ),
  'utf8',
);

const files = [
  {
    ref: 'starter.studio@1.0.0',
    sourceRel: 'source/backgrounds/studio.png',
    ext: 'png',
    buf: studioPng,
  },
  {
    ref: 'starter.finance-grid@1.0.0',
    sourceRel: 'source/backgrounds/finance-grid.png',
    ext: 'png',
    buf: financePng,
  },
  {
    ref: 'starter.presenter-a@1.0.0',
    sourceRel: 'source/characters/presenter-a/body.png',
    ext: 'png',
    buf: presenterPng,
  },
  {
    ref: 'starter.talk@1.0.0',
    sourceRel: 'source/motions/talk.json',
    ext: 'json',
    buf: talkPresetJson,
  },
  {
    ref: 'starter.camera-static@1.0.0',
    sourceRel: 'source/effects/camera-static.json',
    ext: 'json',
    buf: cameraStaticJson,
  },
];

writeWithDir(join(packRoot, 'rights/approval.txt'), `${rightsText}\n`);
writeWithDir(join(packRoot, 'previews/presenter-a.png'), presenterThumbPng);

const distFiles = {};
for (const item of files) {
  writeWithDir(join(packRoot, item.sourceRel), item.buf);
  const hash = sha256(item.buf);
  const distRel = `dist/assets/${hash}.${item.ext}`;
  writeWithDir(join(packRoot, distRel), item.buf);
  distFiles[item.ref] = {
    path: distRel,
    sha256: hash,
    bytes: item.buf.byteLength,
  };
}

const packManifest = {
  schemaVersion: 1,
  id: 'starter',
  version: '1.0.0',
  dependencies: [],
  assets: [
    {
      id: 'starter.studio',
      version: '1.0.0',
      kind: 'background',
      tags: ['studio', 'dark', 'editorial'],
      styleFamily: 'editorial-flat',
      source: ['source/backgrounds/studio.png'],
      rightsId: 'original-m1-placeholder',
      bounds: { width: 1920, height: 1080 },
    },
    {
      id: 'starter.finance-grid',
      version: '1.0.0',
      kind: 'background',
      tags: ['finance', 'grid', 'chart'],
      styleFamily: 'editorial-flat',
      source: ['source/backgrounds/finance-grid.png'],
      rightsId: 'original-m1-placeholder',
      bounds: { width: 1920, height: 1080 },
    },
    {
      id: 'starter.presenter-a',
      version: '1.0.0',
      kind: 'character',
      tags: ['presenter', 'human', 'placeholder'],
      styleFamily: 'editorial-flat',
      source: ['source/characters/presenter-a/body.png'],
      thumbnail: 'previews/presenter-a.png',
      skeleton: 'starter.humanoid@1.0.0',
      rightsId: 'original-m1-placeholder',
      bounds: { width: 480, height: 900 },
      anchor: { x: 0.5, y: 1 },
    },
    {
      id: 'starter.talk',
      version: '1.0.0',
      kind: 'motion',
      tags: ['talk', 'loop', 'presenter'],
      styleFamily: 'editorial-flat',
      source: ['source/motions/talk.json'],
      skeleton: 'starter.humanoid@1.0.0',
      rightsId: 'original-m1-placeholder',
    },
    {
      id: 'starter.camera-static',
      version: '1.0.0',
      kind: 'effect',
      tags: ['camera', 'static'],
      styleFamily: 'editorial-flat',
      source: ['source/effects/camera-static.json'],
      rightsId: 'original-m1-placeholder',
    },
  ],
  rights: [
    {
      id: 'original-m1-placeholder',
      origin: 'original',
      creator: 'video-ai-engine local seed generator',
      license: 'LicenseRef-M1Placeholder',
      proof: 'rights/approval.txt',
      commercialVideo: true,
      redistributeSource: true,
      redistributeRuntime: true,
      attribution: '',
    },
  ],
};

const distCatalog = {
  schemaVersion: 1,
  packId: 'starter',
  packVersion: '1.0.0',
  files: distFiles,
};

writeWithDir(join(packRoot, 'pack.json'), `${JSON.stringify(packManifest, null, 2)}\n`);
writeWithDir(join(packRoot, 'dist/catalog.json'), `${JSON.stringify(distCatalog, null, 2)}\n`);
console.log(`Generated M1 seed pack at ${packRoot} (${files.length} assets).`);
