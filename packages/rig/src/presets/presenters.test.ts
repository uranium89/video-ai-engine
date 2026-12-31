import { describe, expect, it } from 'vitest';
import { MOTION_PRESETS } from './motions.js';
import { samplePresenterPose } from './presenters.js';

const wave = { preset: 'starter.wave@1.0.0', startFrame: 0, durationFrames: 42 };
const talk = { preset: 'starter.talk@1.0.0', startFrame: 42, durationFrames: 65 };

describe('Issue 016: starter presenter poses', () => {
  it.each([24, 30, 60] as const)('samples every starter clip directly at %i fps', fps => {
    for (const clip of Object.values(MOTION_PRESETS)) {
      const track = { ...wave, preset: clip.id + '@' + clip.version, durationFrames: fps * 2 };
      const at = (f: number) => samplePresenterPose([track], track, f, fps, track.durationFrames);
      const last = at(track.durationFrames - 1);
      for (let f = 0; f < track.durationFrames; f++) {
        const { pose } = at(f);
        expect(Object.values(pose).length).toBeGreaterThan(0);
        expect(Object.values(pose).every(bone => Object.values(bone).every(Number.isFinite))).toBe(true);
      }
      expect(at(track.durationFrames - 1)).toEqual(last);
    }
  });

  it('blends the waving arm into speech and switches hand art at half weight', () => {
    const at = (f: number) => samplePresenterPose([wave, talk], f < 42 ? wave : talk, f, 30, 107);
    const cold = at(45);
    expect(at(42).preset).toBe(wave.preset);
    expect(at(44).preset).toBe(wave.preset);
    expect(cold.preset).toBe(talk.preset);
    expect(cold.pose['arm-r']?.rotation).toBeCloseTo(
      ((at(41).pose['arm-r']?.rotation ?? 0) - 14) / 2,
    );
    expect(at(49).pose['arm-r']?.rotation).toBeCloseTo(-14);
    expect(at(45)).toEqual(cold);
  });

  it('releases a gesture into a gap without losing the end pose at a scene cut', () => {
    const stop = samplePresenterPose([wave], wave, 41, 30, 42);
    const release = samplePresenterPose([wave], wave, 41, 30, 90);
    expect(stop.preset).toBe(wave.preset);
    expect(release.preset).toBe('');
    expect(Math.abs(release.pose['arm-r']?.rotation ?? Infinity)).toBeLessThan(1);
    expect(samplePresenterPose([wave], undefined, 42, 30, 90).pose).toEqual({});
  });

  it('alternates stance and preserves foot size when walking or seated', () => {
    const pose = (name: string, f: number) => {
      const track = { ...wave, preset: 'starter.' + name + '@1.0.0' };
      return samplePresenterPose([track], track, f, 30, 42).pose;
    };
    const right = pose('walk-in-place', 0);
    const left = pose('walk-in-place', 16);
    expect(right['thigh-r']?.scaleY).toBeLessThan(1);
    expect(right['thigh-l']?.scaleY).toBe(1);
    expect(left['thigh-l']?.scaleY).toBeLessThan(1);
    expect(left['thigh-r']?.scaleY).toBe(1);
    for (const sample of [left, right, pose('sit', 0)]) {
      for (const side of ['l', 'r']) {
        expect((sample['thigh-' + side]?.scaleY ?? 1) *
          (sample['shin-' + side]?.scaleY ?? 1)).toBeCloseTo(1);
      }
    }
  });

  it('never substitutes a different preset version', () => {
    const invalid = { ...wave, preset: 'starter.wave@2.0.0' };
    expect(() => samplePresenterPose([invalid], invalid, 0, 30, 42)).toThrow(/Missing animation preset/);
  });
});
