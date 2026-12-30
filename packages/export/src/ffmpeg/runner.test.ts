import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildEncodeArgs, writeSilentWav } from './runner.js';

describe('export/ffmpeg runner', () => {
  it('writes exact-length 48 kHz stereo silent WAV header and payload', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vae-wav-'));
    try {
      const wavPath = join(dir, 'silence.wav');
      const samples = writeSilentWav(wavPath, 90, 30);
      expect(samples).toBe(144000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects odd video dimensions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vae-args-'));
    try {
      const wav = join(dir, 'a.wav');
      writeFileSync(wav, Buffer.alloc(44));
      expect(() =>
        buildEncodeArgs(
          {
            framesDir: dir,
            audioWavPath: wav,
            outputPath: join(dir, 'out.mp4'),
            fps: 30,
            width: 1281,
            height: 720,
            encoder: 'h264_videotoolbox',
          },
          join(dir, 'out.tmp.mp4'),
        ),
      ).toThrow(/even/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds deterministic argv without -shortest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vae-args-'));
    try {
      const wav = join(dir, 'a.wav');
      writeFileSync(wav, Buffer.alloc(44));
      const args = buildEncodeArgs(
        {
          framesDir: dir,
          audioWavPath: wav,
          outputPath: join(dir, 'out.mp4'),
          fps: 30,
          width: 1280,
          height: 720,
          encoder: 'h264_videotoolbox',
        },
        join(dir, 'out.tmp.mp4'),
      );
      expect(args).not.toContain('-shortest');
      expect(args).toContain('h264_videotoolbox');
      expect(args).toContain('bt709');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
