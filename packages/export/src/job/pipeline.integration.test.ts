import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  commitChunk,
  computeChunkRanges,
  detectFfmpegCapabilities,
  encodeFramesToMp4,
  materializeFramesDir,
  verifyCommittedChunks,
  verifyMp4,
  writeSilentWav,
} from '../index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'vae-m4-pipeline-'));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i] ?? 0;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makeSolidPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const idat = deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

const VALID_PNG = makeSolidPng(160, 90, 15, 23, 42);

describe('BR-M4-003 & BR-M4-005: Chunk materialize -> encode -> verify integration', () => {
  it('commits chunks, recovers corrupted chunk, materializes frames, encodes and verifies MP4', async () => {
    const caps = await detectFfmpegCapabilities();
    if (!caps.available || !caps.hasAac || (!caps.hasVideoToolboxH264 && !caps.hasLibx264)) {
      return;
    }

    const dir = makeTempDir();
    const jobKey = 'integ-job-001';
    const totalFrames = 30;
    const chunkFrames = 15;
    const ranges = computeChunkRanges(totalFrames, chunkFrames);

    for (const r of ranges) {
      const frames = [];
      for (let f = r.startFrame; f < r.endFrame; f++) {
        frames.push({ frame: f, png: VALID_PNG });
      }
      commitChunk(dir, jobKey, r, frames);
    }

    // Tamper with one file in chunk 0 and confirm only chunk 0 is flagged for re-render.
    writeFileSync(join(dir, 'chunks', ranges[0]!.id, '00000005.png'), Buffer.from('corrupt'));
    const check1 = verifyCommittedChunks(dir, jobKey, totalFrames, chunkFrames);
    expect(check1.corruptedChunkIds).toEqual([ranges[0]!.id]);
    expect(check1.validRanges.map((r) => r.id)).toEqual([ranges[1]!.id]);

    // Re-commit only the missing/corrupted chunk.
    for (const r of check1.missingRanges) {
      const frames = [];
      for (let f = r.startFrame; f < r.endFrame; f++) {
        frames.push({ frame: f, png: VALID_PNG });
      }
      commitChunk(dir, jobKey, r, frames);
    }

    const check2 = verifyCommittedChunks(dir, jobKey, totalFrames, chunkFrames);
    expect(check2.missingRanges).toHaveLength(0);
    expect(check2.completedFrames).toBe(totalFrames);

    const framesDir = join(dir, 'materialized');
    const count = materializeFramesDir(dir, ranges, framesDir);
    expect(count).toBe(totalFrames);

    const wavPath = join(dir, 'mix.wav');
    writeSilentWav(wavPath, totalFrames, 30);

    const mp4Path = join(dir, 'output.mp4');
    const encoder = caps.hasLibx264 ? 'libx264' : 'h264_videotoolbox';
    await encodeFramesToMp4({
      framesDir,
      audioWavPath: wavPath,
      outputPath: mp4Path,
      fps: 30,
      width: 160,
      height: 90,
      encoder,
    });

    const probe = await verifyMp4(mp4Path, {
      expectedFrames: totalFrames,
      expectedWidth: 160,
      expectedHeight: 90,
      expectedFps: 30,
      expectedAudioSampleRate: 48000,
    });
    expect(probe.ok).toBe(true);
    expect(probe.frameCount).toBe(totalFrames);
    expect(probe.decodedFirstAndLast).toBe(true);
  });
});
