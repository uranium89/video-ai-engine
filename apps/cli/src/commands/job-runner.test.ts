import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectLock } from '@video-ai-engine/contracts';
import { encodeMonoWav } from '@video-ai-engine/speech';
import { loadOfflineAudioAndSrt } from './job-runner.js';

function makeTestLock(speech: ProjectLock['speech']): ProjectLock {
  return {
    lockVersion: 1,
    compilerVersion: '1.0.0',
    templateVersion: '1.0.0',
    sourceHash: '0'.repeat(64),
    lockHash: '0'.repeat(64),
    projectId: 'audio-test',
    profile: { width: 1920, height: 1080, fps: 30 },
    seed: 1,
    totalFrames: 120,
    assets: [],
    scenes: [
      {
        id: 's01-silent',
        template: 'title',
        globalStartFrame: 0,
        durationFrames: 60,
        background: 'starter.studio@1.0.0',
        transition: { kind: 'cut', durationFrames: 0 },
        camera: {
          preset: 'starter.camera-static@1.0.0',
          startFrame: 0,
          durationFrames: 60,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [960, 540], zoom: 1 },
        },
        primitives: [],
        actors: [],
        captions: [],
      },
      {
        id: 's02-talk',
        template: 'presenter',
        globalStartFrame: 60,
        durationFrames: 60,
        background: 'starter.studio@1.0.0',
        transition: { kind: 'cut', durationFrames: 0 },
        camera: {
          preset: 'starter.camera-static@1.0.0',
          startFrame: 0,
          durationFrames: 60,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [960, 540], zoom: 1 },
        },
        primitives: [],
        actors: [],
        captions: [],
      },
    ],
    speech,
  };
}

function readStereoLeftSamples(wavBytes: Uint8Array): Int16Array {
  const buf = Buffer.from(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const dataBytes = buf.readUInt32LE(40);
  const samplePairs = dataBytes / 4;
  const out = new Int16Array(samplePairs);
  for (let i = 0; i < samplePairs; i++) {
    out[i] = buf.readInt16LE(44 + i * 4);
  }
  return out;
}

describe('cli/job-runner loadOfflineAudioAndSrt', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves cacheKey-named WAV files via pcmHash metadata and places clips at global frame offsets', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'vae-audio-cache-'));
    tempDirs.push(cacheDir);

    const clipSamples = new Int16Array(4800).fill(12000);
    const clipWav = encodeMonoWav(clipSamples, 48000);
    const pcmHash = createHash('sha256').update(clipWav).digest('hex');
    const cacheKey = 'a'.repeat(64);

    writeFileSync(join(cacheDir, `${cacheKey}.wav`), clipWav);
    writeFileSync(
      join(cacheDir, `${cacheKey}.json`),
      JSON.stringify({ pcmHash, sampleRate: 48000, channels: 1, sampleCount: 4800 }),
      'utf8',
    );

    const lock = makeTestLock([
      {
        key: 's02-talk:0',
        actor: 'host',
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Hello',
        lipSync: true,
        startFrame: 15, // scene-local; global frame = 60 + 15 = 75 -> 2.5s = sample 120000
        durationFrames: 30,
        pcmHash,
        sampleRate: 48000,
        channels: 1,
        sampleCount: 4800,
        words: [],
        visemes: [],
      },
    ]);

    const { wav } = loadOfflineAudioAndSrt(lock, cacheDir);
    const left = readStereoLeftSamples(wav);

    // Scene 1 (0..2s) and scene-local offset (0.5s) must remain silent.
    expect(left[0]).toBe(0);
    expect(left[24000]).toBe(0); // frame 15 (0.5s) would only be nonzero if globalStartFrame was ignored.
    expect(left[119999]).toBe(0);

    // Global frame 75 (2.5s = sample 120000) must carry the clip audio.
    expect(Math.abs(left[120000] ?? 0)).toBeGreaterThan(5000);
  });

  it('throws instead of returning silence when cached audio is missing', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'vae-audio-missing-'));
    tempDirs.push(cacheDir);

    const lock = makeTestLock([
      {
        key: 's02-talk:0',
        actor: 'host',
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Missing',
        lipSync: true,
        startFrame: 0,
        durationFrames: 30,
        pcmHash: 'f'.repeat(64),
        sampleRate: 48000,
        channels: 1,
        sampleCount: 4800,
        words: [],
        visemes: [],
      },
    ]);

    expect(() => loadOfflineAudioAndSrt(lock, cacheDir)).toThrow(/Missing cached speech audio/);
  });

  it('throws when cached audio fails SHA-256 verification', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'vae-audio-corrupt-'));
    tempDirs.push(cacheDir);

    const expectedHash = 'b'.repeat(64);
    const badWav = encodeMonoWav(new Int16Array(1600).fill(500), 48000);
    const cacheKey = 'c'.repeat(64);
    writeFileSync(join(cacheDir, `${cacheKey}.wav`), badWav);
    writeFileSync(
      join(cacheDir, `${cacheKey}.json`),
      JSON.stringify({ pcmHash: expectedHash, sampleRate: 48000, channels: 1, sampleCount: 1600 }),
      'utf8',
    );

    const lock = makeTestLock([
      {
        key: 's02-talk:0',
        actor: 'host',
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: 'Corrupt',
        lipSync: true,
        startFrame: 0,
        durationFrames: 30,
        pcmHash: expectedHash,
        sampleRate: 48000,
        channels: 1,
        sampleCount: 1600,
        words: [],
        visemes: [],
      },
    ]);

    expect(() => loadOfflineAudioAndSrt(lock, cacheDir)).toThrow(/hash mismatch/);
  });
});
