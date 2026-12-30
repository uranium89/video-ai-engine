import { describe, expect, it } from 'vitest';
import {
  CAMERA_PRESET_NAMES,
  evaluateCamera,
  evaluateParticles,
  evaluateTransition,
  listMotionPresetIds,
  MOTION_PRESETS,
  TRANSITION_PRESET_NAMES,
  validateMotionClip,
} from './index.js';

describe('BR-M2-005: motion, camera, transition, and particle presets', () => {
  it('defines 12 valid motion presets targeting starter.humanoid@1.0.0', () => {
    const ids = listMotionPresetIds();
    expect(ids.length).toBe(12);
    for (const id of ids) {
      const clip = MOTION_PRESETS[id];
      expect(clip).toBeDefined();
      if (clip !== undefined) {
        expect(() => validateMotionClip(clip)).not.toThrow();
        expect(clip.skeleton).toBe('starter.humanoid@1.0.0');
      }
    }
  });

  it('evaluates all 6 camera presets cleanly with clamped zoom', () => {
    expect(CAMERA_PRESET_NAMES.length).toBe(6);
    for (const preset of CAMERA_PRESET_NAMES) {
      const start = evaluateCamera(
        {
          preset,
          startFrame: 0,
          durationFrames: 60,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [1000, 500], zoom: 1.2 },
          targetPosition: [800, 600],
          viewportWidth: 1920,
          viewportHeight: 1080,
        },
        0,
      );
      const end = evaluateCamera(
        {
          preset,
          startFrame: 0,
          durationFrames: 60,
          from: { center: [960, 540], zoom: 1 },
          to: { center: [1000, 500], zoom: 1.2 },
          targetPosition: [800, 600],
          viewportWidth: 1920,
          viewportHeight: 1080,
        },
        59,
      );
      expect(start.zoom).toBeGreaterThanOrEqual(0.25);
      expect(end.zoom).toBeLessThanOrEqual(4);
    }
  });

  it('evaluates all 6 transitions and treats 1-frame transitions as cuts', () => {
    expect(TRANSITION_PRESET_NAMES.length).toBe(6);
    for (const kind of TRANSITION_PRESET_NAMES) {
      const cutLike = evaluateTransition(kind, 1, 0, 1920);
      expect(cutLike.active).toBe(false);
      expect(cutLike.progress).toBe(1);
    }
    const wipeMid = evaluateTransition('wipe', 21, 10, 1920);
    expect(wipeMid.active).toBe(true);
    expect(wipeMid.wipeClipWidth).toBe(960);
  });

  it('evaluates particles identically from cold state and reverse seek', () => {
    const cfg = {
      preset: 'sparkles' as const,
      seed: 42,
      sceneIndex: 0,
      emitterIndex: 0,
      maxCount: 40,
      width: 1920,
      height: 1080,
      durationFrames: 120,
      lifetimeFrames: 40,
    };
    const a = evaluateParticles(cfg, 50);
    const b = evaluateParticles(cfg, 12);
    const c = evaluateParticles(cfg, 50);
    expect(a).toEqual(c);
    expect(a).not.toEqual(b);
  });
});
