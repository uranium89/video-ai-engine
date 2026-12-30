import { describe, expect, it } from 'vitest';
import {
  applyEasing,
  lerp,
  lerpAngleDeg,
  loopLocalFrame,
  sampleKeyframes,
  seededUnitFloat,
  shortestSignedAngleDeg,
  transitionProgress,
} from './interpolate.js';

describe('pure interpolation and deterministic sampling', () => {
  it('evaluates all allowlisted easings with clamping', () => {
    expect(applyEasing(-0.5, 'linear')).toBe(0);
    expect(applyEasing(1.5, 'linear')).toBe(1);
    expect(applyEasing(0.5, 'step')).toBe(0);
    expect(applyEasing(1, 'step')).toBe(1);
    expect(applyEasing(0.5, 'easeInQuad')).toBeCloseTo(0.25);
    expect(applyEasing(0.5, 'easeOutQuad')).toBeCloseTo(0.75);
    expect(applyEasing(0, 'easeInOutCubic')).toBe(0);
    expect(applyEasing(0.5, 'easeInOutCubic')).toBeCloseTo(0.5);
    expect(applyEasing(1, 'easeInOutCubic')).toBe(1);
    expect(applyEasing(0, 'easeOutBack')).toBeCloseTo(0);
    expect(applyEasing(1, 'easeOutBack')).toBeCloseTo(1);
    expect(applyEasing(0.7, 'easeOutBack')).toBeGreaterThan(1);
  });

  it('interpolates scalars and shortest signed angles', () => {
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(shortestSignedAngleDeg(350, 10)).toBe(20);
    expect(shortestSignedAngleDeg(10, 350)).toBe(-20);
    expect(lerpAngleDeg(350, 10, 0.5)).toBe(360);
    expect(lerpAngleDeg(10, 350, 0.5)).toBe(0);
  });

  it('handles loop modes including single-frame edge cases', () => {
    expect(loopLocalFrame(0, 1, 'once')).toBe(0);
    expect(loopLocalFrame(5, 1, 'repeat')).toBe(0);
    expect(loopLocalFrame(5, 1, 'pingpong')).toBe(0);

    expect(loopLocalFrame(-2, 10, 'once')).toBe(0);
    expect(loopLocalFrame(5, 10, 'once')).toBe(5);
    expect(loopLocalFrame(20, 10, 'once')).toBe(9);

    expect(loopLocalFrame(10, 10, 'repeat')).toBe(0);
    expect(loopLocalFrame(13, 10, 'repeat')).toBe(3);

    expect(loopLocalFrame(0, 4, 'pingpong')).toBe(0);
    expect(loopLocalFrame(3, 4, 'pingpong')).toBe(3);
    expect(loopLocalFrame(4, 4, 'pingpong')).toBe(2);
    expect(loopLocalFrame(6, 4, 'pingpong')).toBe(0);
  });

  it('computes transition progress accurately', () => {
    expect(transitionProgress(0, 1)).toBe(1);
    expect(transitionProgress(0, 15)).toBe(0);
    expect(transitionProgress(7, 15)).toBeCloseTo(0.5);
    expect(transitionProgress(14, 15)).toBe(1);
    expect(transitionProgress(20, 15)).toBe(1);
  });

  it('produces identical results across reverse seeks and repeats', () => {
    const keys = [
      { frame: 0, value: 0, ease: 'easeInOutCubic' as const },
      { frame: 10, value: 100, ease: 'linear' as const },
      { frame: 20, value: 50 },
    ];
    const forward = [0, 5, 10, 15, 20].map((f) => sampleKeyframes(keys, f));
    const backward = [20, 15, 10, 5, 0].map((f) => sampleKeyframes(keys, f)).reverse();
    expect(backward).toEqual(forward);
    expect(sampleKeyframes(keys, 5)).toBe(forward[1]);
  });

  it('generates deterministic stateless PRNG values', () => {
    const a = seededUnitFloat(42, 0, 1, 2);
    const b = seededUnitFloat(42, 0, 1, 2);
    const c = seededUnitFloat(42, 0, 1, 3);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });
});
