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

describe('Presenter acting', () => {
  function pose(name: string, frame: number, durationFrames = 120) {
    const track = { ...wave, preset: 'starter.' + name + '@1.0.0', durationFrames };
    return samplePresenterPose([track], track, frame, 30, durationFrames).pose;
  }

  it('anticipates a point in the opposite direction and settles the wrist', () => {
    for (const [direction, side] of [['left', 'l'], ['right', 'r']]) {
      const arm = 'arm-' + side;
      const name = 'point-' + direction;
      const prep = pose(name, 3, 30)[arm]?.rotation ?? 0;
      const reach = pose(name, 12, 30)[arm]?.rotation ?? 0;
      expect(prep * reach).toBeLessThan(0);
      expect(pose(name, 29, 30)['hand-' + side]?.rotation).toBe(0);
    }
  });

  it('keeps a supporting leg grounded throughout the stride', () => {
    for (let f = 0; f < 32; f++) {
      const p = pose('walk-in-place', f);
      expect(p.pelvis?.y).toBe(0);
      expect([p['thigh-l']?.scaleY, p['thigh-r']?.scaleY]).toContain(1);
    }
  });

  it('preserves torso area, including single-frame gestures and cycle boundaries', () => {
    for (const clip of Object.values(MOTION_PRESETS)) {
      const name = clip.id.slice('starter.'.length);
      for (const p of [pose(name, 0, 1), pose(name, 12), pose(name, 60)]) {
        expect((p.torso?.scaleX ?? 0) * (p.torso?.scaleY ?? 0)).toBeCloseTo(1, 8);
      }
      if (clip.loop !== 'repeat') continue;
      const start = pose(name, 0);
      const next = pose(name, clip.durationFrames);
      for (const [id, bone] of Object.entries(start)) {
        expect(next[id]?.rotation).toBeCloseTo(bone.rotation, 8);
        expect(next[id]?.y).toBeCloseTo(bone.y, 8);
      }
    }
  });
});

it.each(['wave', 'talk'])('opens the elbow through neutral from think to %s', name => {
  const think = { ...wave, preset: 'starter.think@1.0.0' };
  const next = { ...talk, preset: 'starter.' + name + '@1.0.0' };
  const at = (f: number) => samplePresenterPose([think, next], next, f, 30, 107).pose['forearm-r']?.rotation;
  expect(at(45)).toBeGreaterThan(0);
  expect(at(45)).toBeLessThan(60);
  for (let f = 42; f <= 49; f++) expect(Math.abs(at(f) ?? Infinity)).toBeLessThan(160);
});
