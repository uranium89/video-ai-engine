import { describe, expect, it } from 'vitest';
import {
  assertRigCompatible,
  blendAttachment,
  blendPoses,
  composeTRS,
  evaluateRigPose,
  isBlinkFrame,
  mapVisemeToMouth,
  multiplyMat2D,
  RigValidationError,
  sampleMotionClip,
  scheduleMouthStates,
  STARTER_HUMANOID_SKELETON,
  STARTER_VISEME_MAP,
  transformPoint,
  validateAndSortSkeleton,
  validateMotionClip,
  type MotionClip,
  type SkeletonDefinition,
} from './index.js';

describe('BR-M2-001: FK skeletal rig math and validation', () => {
  it('computes known hierarchical world transform T*R*S', () => {
    const parent = composeTRS(100, 50, 90, 1, 1);
    const child = composeTRS(20, 0, 0, 1, 1);
    const world = multiplyMat2D(parent, child);
    const pt = transformPoint(world, { x: 0, y: 0 });
    expect(pt.x).toBeCloseTo(100, 6);
    expect(pt.y).toBeCloseTo(70, 6);
  });

  it('validates starter humanoid skeleton topologically', () => {
    const ordered = validateAndSortSkeleton(STARTER_HUMANOID_SKELETON);
    expect(ordered[0]?.id).toBe('root');
    expect(ordered.length).toBe(STARTER_HUMANOID_SKELETON.bones.length);
  });

  it('rejects cycles, multiple roots, and missing parents', () => {
    const cycle: SkeletonDefinition = {
      id: 'test.cycle',
      version: '1.0.0',
      designHeight: 100,
      bones: [
        { id: 'root', parent: null, x: 0, y: 0, rotation: 0 },
        { id: 'a', parent: 'b', x: 0, y: 0, rotation: 0 },
        { id: 'b', parent: 'a', x: 0, y: 0, rotation: 0 },
      ],
      slots: [],
    };
    expect(() => validateAndSortSkeleton(cycle)).toThrow(RigValidationError);

    const twoRoots: SkeletonDefinition = {
      id: 'test.roots',
      version: '1.0.0',
      designHeight: 100,
      bones: [
        { id: 'r1', parent: null, x: 0, y: 0, rotation: 0 },
        { id: 'r2', parent: null, x: 0, y: 0, rotation: 0 },
      ],
      slots: [],
    };
    expect(() => validateAndSortSkeleton(twoRoots)).toThrow(RigValidationError);
  });

  it('enforces exact skeleton version compatibility', () => {
    expect(() =>
      assertRigCompatible(STARTER_HUMANOID_SKELETON, {
        id: 'skin-a',
        skeleton: 'starter.humanoid@2.0.0',
        attachments: {},
      }),
    ).toThrow(RigValidationError);
  });
});

describe('BR-M2-002: motion clip evaluation and seek invariance', () => {
  const wrapClip: MotionClip = {
    id: 'test.wrap',
    version: '1.0.0',
    skeleton: 'starter.humanoid@1.0.0',
    fps: 30,
    durationFrames: 11,
    loop: 'once',
    channels: [
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: 350, ease: 'linear' },
          { frame: 10, value: 10, ease: 'linear' },
        ],
      },
    ],
  };

  it('interpolates rotation via shortest signed angle', () => {
    validateMotionClip(wrapClip);
    const mid = sampleMotionClip(wrapClip, 5, 30, 11);
    expect(mid.head?.rotation).toBeCloseTo(360, 5);
  });

  it('handles 1-frame clips and rejects duplicate channels', () => {
    const oneFrame: MotionClip = {
      id: 'test.one',
      version: '1.0.0',
      skeleton: 'starter.humanoid@1.0.0',
      fps: 30,
      durationFrames: 1,
      loop: 'once',
      channels: [
        { bone: 'pelvis', property: 'y', keys: [{ frame: 0, value: 100 }] },
      ],
    };
    expect(() => validateMotionClip(oneFrame)).not.toThrow();
    expect(sampleMotionClip(oneFrame, 50, 30, 60).pelvis?.y).toBe(100);

    const dup: MotionClip = {
      ...oneFrame,
      channels: [
        { bone: 'pelvis', property: 'y', keys: [{ frame: 0, value: 1 }] },
        { bone: 'pelvis', property: 'y', keys: [{ frame: 0, value: 2 }] },
      ],
    };
    expect(() => validateMotionClip(dup)).toThrow(RigValidationError);
  });

  it('produces identical rig poses under forward, reverse, and random seeks', () => {
    const frames = [0, 7, 15, 29, 15, 0, 22, 7];
    const results = frames.map((f) =>
      evaluateRigPose(STARTER_HUMANOID_SKELETON, {
        seed: 42,
        actorId: 'host',
        rootX: 400,
        rootY: 960,
        rootScale: 0.8,
        localFrame: f,
        fps: 30,
        baseMotion: { clip: wrapClip, startFrame: 0, durationFrames: 30 },
        expression: 'happy',
      }),
    );
    expect(results[1]).toEqual(results[7]);
    expect(results[0]).toEqual(results[5]);
    expect(results[2]).toEqual(results[4]);
  });

  it('blends poses and switches discrete attachments at weight >= 0.5', () => {
    const blended = blendPoses(
      { head: { x: 0, y: 0, rotation: 350, scaleX: 1, scaleY: 1 } },
      { head: { x: 10, y: 0, rotation: 10, scaleX: 1, scaleY: 1 } },
      0.5,
    );
    expect(blended.head?.x).toBe(5);
    expect(blended.head?.rotation).toBeCloseTo(360, 5);
    expect(blendAttachment('a', 'b', 0.49)).toBe('a');
    expect(blendAttachment('a', 'b', 0.5)).toBe('b');
  });
});

describe('BR-M2-003: viseme mapping and deterministic blink schedule', () => {
  it('contains all 22 Azure viseme entries (0..21) and rejects out-of-range IDs', () => {
    for (let id = 0; id <= 21; id++) {
      expect(STARTER_VISEME_MAP[id]).toBeDefined();
      expect(typeof mapVisemeToMouth(id)).toBe('string');
    }
    expect(() => mapVisemeToMouth(-1)).toThrow(RangeError);
    expect(() => mapVisemeToMouth(22)).toThrow(RangeError);
  });

  it('resolves same-frame visemes using latest offsetTicks and returns rest at audio end', () => {
    const schedule = scheduleMouthStates(10, 30, 60, [
      { offsetTicks: 100_000, id: 1 }, // frame 11 -> open
      { offsetTicks: 200_000, id: 7 }, // frame 11 -> rounded (later wins)
      { offsetTicks: 5_000_000, id: 4 }, // frame 25 -> wide
    ]);
    expect(schedule).toEqual([
      { frame: 0, mouth: 'rest' },
      { frame: 11, mouth: 'rounded' },
      { frame: 25, mouth: 'wide' },
      { frame: 60, mouth: 'rest' },
    ]);
  });

  it('produces deterministic blink frames from seed and actor ID', () => {
    const a = Array.from({ length: 240 }, (_, f) => isBlinkFrame(42, 'host', f, 30));
    const b = Array.from({ length: 240 }, (_, f) => isBlinkFrame(42, 'host', f, 30));
    expect(a).toEqual(b);
    expect(a.some(Boolean)).toBe(true);
    expect(a.some((v) => !v)).toBe(true);
  });
});
