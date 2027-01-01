import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { encodeMonoWav } from '@video-ai-engine/speech';
import type { AudioCue, ProjectLock } from '@video-ai-engine/contracts';
import { mixSoundtrack } from './soundtrack.js';

const path = join(mkdtempSync(join(tmpdir(), 'audio-test-')), 'tone.wav');
writeFileSync(path, encodeMonoWav(new Int16Array(800).fill(16000)));
const cue: AudioCue = { kind: 'music', asset: 'tone', volume: 1, startFrame: 0, offsetFrames: 0, durationFrames: 30 };
function render(audio: AudioCue[]) {
  const lock = { profile: { fps: 30 }, audio } as unknown as ProjectLock;
  const speech = [{ startSample: 6000, samples: new Int16Array(5000) }];
  const wav = mixSoundtrack(lock, speech, 48000, { tone: path });
  expect(wav.length).toBe(44 + 48000 * 4);
  return (sample: number) => Buffer.from(wav.buffer, wav.byteOffset).readInt16LE(44 + sample * 4);
}
it('BR-AUD-01 loops, fades, ducks and recovers after narration', () => {
  const sample = render([{ ...cue, fadeInFrames: 1, fadeOutFrames: 1 }]);
  expect(sample(0)).toBe(0);
  expect(sample(2000)).toBe(16000);
  expect(sample(7000)).toBe(4800);
  expect(sample(30000)).toBe(16000);
  expect(sample(47999)).toBe(0);
});
it('BR-AUD-01 starts overlapping effects on the exact frame and stops at source end', () => {
  const fx = { ...cue, kind: 'sfx' as const, startFrame: 1, durationFrames: 29 };
  const sample = render([fx, fx]);
  expect(sample(1599)).toBe(0);
  expect(sample(1600)).toBeGreaterThan(30000);
  expect(sample(1600)).toBeLessThan(32767);
  expect(sample(2400)).toBe(0);
});
