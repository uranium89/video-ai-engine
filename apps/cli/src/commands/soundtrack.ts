import { readFileSync } from 'node:fs';
import type { ProjectLock } from '@video-ai-engine/contracts';
import { decodeMonoWav, mixAudioTimeline, type PlacedAudioClip, type TimelineClip } from '@video-ai-engine/speech';
import { frameToSampleFloor } from '@video-ai-engine/timeline';

export function mixSoundtrack(
  lock: ProjectLock, speech: readonly PlacedAudioClip[], totalSamples: number,
  files: Readonly<Record<string, string>>,
): Uint8Array {
  const clips: TimelineClip[] = [...speech];
  const cache = new Map<string, Int16Array>();
  const samplesAt = (frame: number) => frameToSampleFloor(frame, lock.profile.fps);
  const voices = [...speech].sort((a, b) => a.startSample - b.startSample);
  for (const cue of lock.audio ?? []) {
    let samples = cache.get(cue.asset);
    if (!samples) {
      const path = files[cue.asset];
      if (!path) throw new Error('Missing audio file for ' + cue.asset);
      const decoded = decodeMonoWav(readFileSync(path));
      if (decoded.sampleRate !== 48000 || !decoded.samples.length) {
        throw new Error('Expected nonempty 48 kHz audio for ' + cue.asset);
      }
      samples = decoded.samples;
      cache.set(cue.asset, samples);
    }
    const music = cue.kind === 'music';
    const startSample = samplesAt(cue.startFrame);
    const offsetSamples = samplesAt(cue.offsetFrames);
    const duration = samplesAt(cue.durationFrames);
    const lengthSamples = music && (cue.loop ?? true) ? duration :
      Math.min(duration, samples.length - offsetSamples);
    if (lengthSamples <= 0) continue;
    const fadeIn = samplesAt(cue.fadeInFrames ?? 0);
    const fadeOut = samplesAt(cue.fadeOutFrames ?? 0);
    let voiceIndex = 0;
    let duck = 1;
    clips.push({
      startSample, samples, offsetSamples, lengthSamples,
      gain: cue.volume ?? (music ? 0.22 : 0.45),
      envelope(i) {
        const t = startSample + i;
        if (music && cue.ducking !== false) {
          let voice = voices[voiceIndex];
          while (voice && t >= voice.startSample + voice.samples.length) voice = voices[++voiceIndex];
          // Ramp down over 50 ms before speech, release over 250 ms.
          duck = voice && t >= voice.startSample - 2400
            ? Math.max(0.3, duck - 0.7 / 2400) : Math.min(1, duck + 0.7 / 12000);
        }
        return duck * Math.min(1, fadeIn ? i / fadeIn : 1,
          fadeOut ? (lengthSamples - 1 - i) / fadeOut : 1);
      },
    });
  }
  return mixAudioTimeline(clips, totalSamples, { limiter: 'soft-tanh' }).wavBytes;
}
