import type { MotionClip } from '../motion.js';

const SKELETON = 'starter.humanoid@1.0.0';

/**
 * 12 starter motion/gesture presets targeting starter.humanoid@1.0.0 per docs/ASSETS.md §5 & BR-M2-005.
 */
export const MOTION_PRESETS: Readonly<Record<string, MotionClip>> = {
  'starter.idle': {
    id: 'starter.idle',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 60,
    loop: 'repeat',
    channels: [
      {
        bone: 'torso',
        property: 'y',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 30, value: -4, ease: 'easeInOutCubic' },
          { frame: 59, value: 0, ease: 'linear' },
        ],
      },
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: -1, ease: 'easeInOutCubic' },
          { frame: 30, value: 1, ease: 'easeInOutCubic' },
          { frame: 59, value: -1, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.talk': {
    id: 'starter.talk',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 30,
    loop: 'repeat',
    channels: [
      {
        bone: 'torso',
        property: 'y',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 15, value: -5, ease: 'easeInOutCubic' },
          { frame: 29, value: 0, ease: 'linear' },
        ],
      },
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: -3, ease: 'easeInOutCubic' },
          { frame: 10, value: 3, ease: 'easeInOutCubic' },
          { frame: 20, value: -2, ease: 'easeInOutCubic' },
          { frame: 29, value: -3, ease: 'linear' },
        ],
      },
      {
        bone: 'forearm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -18, ease: 'easeInOutCubic' },
          { frame: 15, value: -32, ease: 'easeInOutCubic' },
          { frame: 29, value: -18, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.listen': {
    id: 'starter.listen',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 60,
    loop: 'repeat',
    channels: [
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: 4, ease: 'easeInOutCubic' },
          { frame: 30, value: 7, ease: 'easeInOutCubic' },
          { frame: 59, value: 4, ease: 'linear' },
        ],
      },
      {
        bone: 'torso',
        property: 'rotation',
        keys: [
          { frame: 0, value: 2, ease: 'easeInOutCubic' },
          { frame: 30, value: 1, ease: 'easeInOutCubic' },
          { frame: 59, value: 2, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.point-left': {
    id: 'starter.point-left',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 30,
    loop: 'once',
    channels: [
      {
        bone: 'arm-l',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutQuad' },
          { frame: 12, value: 82, ease: 'easeInOutCubic' },
          { frame: 29, value: 80, ease: 'linear' },
        ],
      },
      {
        bone: 'forearm-l',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutQuad' },
          { frame: 12, value: 10, ease: 'easeInOutCubic' },
          { frame: 29, value: 8, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.point-right': {
    id: 'starter.point-right',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 30,
    loop: 'once',
    channels: [
      {
        bone: 'arm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutQuad' },
          { frame: 12, value: -82, ease: 'easeInOutCubic' },
          { frame: 29, value: -80, ease: 'linear' },
        ],
      },
      {
        bone: 'forearm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutQuad' },
          { frame: 12, value: -10, ease: 'easeInOutCubic' },
          { frame: 29, value: -8, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.nod': {
    id: 'starter.nod',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 30,
    loop: 'once',
    channels: [
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 12, value: 12, ease: 'easeInOutCubic' },
          { frame: 29, value: 0, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.shake-head': {
    id: 'starter.shake-head',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 36,
    loop: 'once',
    channels: [
      {
        bone: 'head',
        property: 'x',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 9, value: -10, ease: 'easeInOutCubic' },
          { frame: 18, value: 10, ease: 'easeInOutCubic' },
          { frame: 27, value: -6, ease: 'easeInOutCubic' },
          { frame: 35, value: 0, ease: 'linear' },
        ],
      },
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 9, value: -6, ease: 'easeInOutCubic' },
          { frame: 18, value: 6, ease: 'easeInOutCubic' },
          { frame: 35, value: 0, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.wave': {
    id: 'starter.wave',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 45,
    loop: 'repeat',
    channels: [
      {
        bone: 'arm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -120, ease: 'easeInOutCubic' },
          { frame: 22, value: -130, ease: 'easeInOutCubic' },
          { frame: 44, value: -120, ease: 'linear' },
        ],
      },
      {
        bone: 'forearm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -24, ease: 'easeInOutCubic' },
          { frame: 11, value: 24, ease: 'easeInOutCubic' },
          { frame: 22, value: -24, ease: 'easeInOutCubic' },
          { frame: 33, value: 24, ease: 'easeInOutCubic' },
          { frame: 44, value: -24, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.think': {
    id: 'starter.think',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 45,
    loop: 'repeat',
    channels: [
      {
        bone: 'head',
        property: 'rotation',
        keys: [
          { frame: 0, value: -8, ease: 'easeInOutCubic' },
          { frame: 22, value: -5, ease: 'easeInOutCubic' },
          { frame: 44, value: -8, ease: 'linear' },
        ],
      },
      {
        bone: 'arm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -45, ease: 'easeInOutCubic' },
          { frame: 44, value: -45, ease: 'linear' },
        ],
      },
      {
        bone: 'forearm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -95, ease: 'easeInOutCubic' },
          { frame: 44, value: -95, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.surprised': {
    id: 'starter.surprised',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 24,
    loop: 'once',
    channels: [
      {
        bone: 'torso',
        property: 'y',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutBack' },
          { frame: 8, value: -18, ease: 'easeInOutCubic' },
          { frame: 23, value: -4, ease: 'linear' },
        ],
      },
      {
        bone: 'arm-l',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutBack' },
          { frame: 8, value: 42, ease: 'easeInOutCubic' },
          { frame: 23, value: 18, ease: 'linear' },
        ],
      },
      {
        bone: 'arm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: 0, ease: 'easeOutBack' },
          { frame: 8, value: -42, ease: 'easeInOutCubic' },
          { frame: 23, value: -18, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.walk-in-place': {
    id: 'starter.walk-in-place',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 32,
    loop: 'repeat',
    channels: [
      {
        bone: 'thigh-l',
        property: 'rotation',
        keys: [
          { frame: 0, value: -22, ease: 'easeInOutCubic' },
          { frame: 16, value: 22, ease: 'easeInOutCubic' },
          { frame: 31, value: -22, ease: 'linear' },
        ],
      },
      {
        bone: 'thigh-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: 22, ease: 'easeInOutCubic' },
          { frame: 16, value: -22, ease: 'easeInOutCubic' },
          { frame: 31, value: 22, ease: 'linear' },
        ],
      },
      {
        bone: 'arm-l',
        property: 'rotation',
        keys: [
          { frame: 0, value: 18, ease: 'easeInOutCubic' },
          { frame: 16, value: -18, ease: 'easeInOutCubic' },
          { frame: 31, value: 18, ease: 'linear' },
        ],
      },
      {
        bone: 'arm-r',
        property: 'rotation',
        keys: [
          { frame: 0, value: -18, ease: 'easeInOutCubic' },
          { frame: 16, value: 18, ease: 'easeInOutCubic' },
          { frame: 31, value: -18, ease: 'linear' },
        ],
      },
      {
        bone: 'pelvis',
        property: 'y',
        keys: [
          { frame: 0, value: 0, ease: 'easeInOutCubic' },
          { frame: 8, value: -10, ease: 'easeInOutCubic' },
          { frame: 16, value: 0, ease: 'easeInOutCubic' },
          { frame: 24, value: -10, ease: 'easeInOutCubic' },
          { frame: 31, value: 0, ease: 'linear' },
        ],
      },
    ],
  },
  'starter.sit': {
    id: 'starter.sit',
    version: '1.0.0',
    skeleton: SKELETON,
    fps: 30,
    durationFrames: 1,
    loop: 'once',
    channels: [
      {
        bone: 'pelvis',
        property: 'y',
        keys: [{ frame: 0, value: 110, ease: 'linear' }],
      },
      {
        bone: 'thigh-l',
        property: 'rotation',
        keys: [{ frame: 0, value: -82, ease: 'linear' }],
      },
      {
        bone: 'shin-l',
        property: 'rotation',
        keys: [{ frame: 0, value: 82, ease: 'linear' }],
      },
      {
        bone: 'thigh-r',
        property: 'rotation',
        keys: [{ frame: 0, value: -82, ease: 'linear' }],
      },
      {
        bone: 'shin-r',
        property: 'rotation',
        keys: [{ frame: 0, value: 82, ease: 'linear' }],
      },
    ],
  },
};

export function listMotionPresetIds(): readonly string[] {
  return Object.keys(MOTION_PRESETS).sort();
}

export function getMotionPreset(refOrId: string): MotionClip | undefined {
  const id = refOrId.split('@')[0] ?? refOrId;
  return MOTION_PRESETS[id];
}
