import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBinary } from './exec.js';
import { detectFfmpegCapabilities, encodeFramesToMp4, writeSilentWav } from './runner.js';
import { verifyMp4 } from './probe.js';

describe('export/ffmpeg integration (Issue 005)', () => {
  it('encodes and verifies a 90-frame 720p30 fixture with silence', async () => {
    const caps = await detectFfmpegCapabilities();
    expect(caps.available).toBe(true);
    expect(caps.hasAac).toBe(true);

    const encoder = caps.hasVideoToolboxH264 ? 'h264_videotoolbox' : 'libx264';
    const dir = mkdtempSync(join(tmpdir(), 'vae-m0-ffmpeg-'));
    try {
      const framesDir = join(dir, 'frames');
      mkdirSync(framesDir, { recursive: true });
      const genRes = await runBinary(
        'ffmpeg',
        [
          '-nostdin',
          '-hide_banner',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=3:size=1280x720:rate=30',
          '-start_number',
          '0',
          '-frames:v',
          '90',
          join(framesDir, '%08d.png'),
        ],
        { timeoutMs: 30_000 },
      );
      expect(genRes.code).toBe(0);

      const wavPath = join(dir, 'silence.wav');
      writeSilentWav(wavPath, 90, 30);

      const mp4Path = join(dir, 'fixture.mp4');
      await encodeFramesToMp4({
        framesDir,
        audioWavPath: wavPath,
        outputPath: mp4Path,
        fps: 30,
        width: 1280,
        height: 720,
        encoder,
      });

      const report = await verifyMp4(mp4Path, {
        expectedFrames: 90,
        expectedWidth: 1280,
        expectedHeight: 720,
        expectedFps: 30,
        expectedAudioSampleRate: 48000,
      });

      expect(report.ok, report.errors.join('; ')).toBe(true);
      expect(report.frameCount).toBe(90);
      expect(report.videoCodec).toBe('h264');
      expect(report.audioCodec).toBe('aac');
      expect(report.decodedFirstAndLast).toBe(true);

      const streamed = join(dir, 'streamed.mp4');
      const input = Readable.from((function* () {
        for (let frame = 0; frame < 90; frame++) {
          yield readFileSync(join(framesDir, String(frame).padStart(8, '0') + '.png'));
        }
      })());
      const args = await encodeFramesToMp4({
        framesDir, input, audioWavPath: wavPath, outputPath: streamed, fps: 30,
        width: 1280, height: 720, encoder,
      });
      expect(args).toContain('pipe:0');
      const streamedReport = await verifyMp4(streamed, {
        expectedFrames: 90, expectedWidth: 1280, expectedHeight: 720,
        expectedFps: 30, expectedAudioSampleRate: 48000,
      });
      expect(streamedReport.ok, streamedReport.errors.join('; ')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
