import { lerp } from '@video-ai-engine/timeline';

export type CameraPresetName =
  | 'static'
  | 'slow-push'
  | 'pull-back'
  | 'pan-left'
  | 'pan-right'
  | 'follow-target';

export interface CameraSample {
  readonly centerX: number;
  readonly centerY: number;
  readonly zoom: number;
}

export interface CameraEvalInput {
  readonly preset: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly from: {
    readonly center: readonly [number, number];
    readonly zoom: number;
  };
  readonly to: {
    readonly center: readonly [number, number];
    readonly zoom: number;
  };
  readonly targetPosition?: readonly [number, number];
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export const CAMERA_PRESET_NAMES: readonly CameraPresetName[] = [
  'static',
  'slow-push',
  'pull-back',
  'pan-left',
  'pan-right',
  'follow-target',
];

function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.max(0.25, Math.min(4, z));
}

function normalizeCameraPreset(refOrId: string): CameraPresetName {
  const id = refOrId.split('@')[0] ?? refOrId;
  if (id.endsWith('slow-push')) return 'slow-push';
  if (id.endsWith('pull-back')) return 'pull-back';
  if (id.endsWith('pan-left')) return 'pan-left';
  if (id.endsWith('pan-right')) return 'pan-right';
  if (id.endsWith('follow-target')) return 'follow-target';
  return 'static';
}

/**
 * Pure camera evaluator per docs/ANIMATION.md §5 & BR-M2-005.
 */
export function evaluateCamera(input: CameraEvalInput, localFrame: number): CameraSample {
  const preset = normalizeCameraPreset(input.preset);
  const denom = Math.max(1, input.durationFrames - 1);
  const t = Math.max(0, Math.min(1, (localFrame - input.startFrame) / denom));

  if (preset === 'static') {
    return {
      centerX: input.from.center[0],
      centerY: input.from.center[1],
      zoom: clampZoom(input.from.zoom),
    };
  }

  if (preset === 'follow-target' && input.targetPosition !== undefined) {
    return {
      centerX: lerp(input.from.center[0], input.targetPosition[0], t, 'easeInOutCubic'),
      centerY: lerp(input.from.center[1], input.targetPosition[1], t, 'easeInOutCubic'),
      zoom: clampZoom(lerp(input.from.zoom, input.to.zoom, t, 'easeInOutCubic')),
    };
  }

  if (preset === 'slow-push') {
    const endZoom = input.to.zoom > input.from.zoom ? input.to.zoom : input.from.zoom * 1.12;
    return {
      centerX: lerp(input.from.center[0], input.to.center[0], t, 'easeInOutCubic'),
      centerY: lerp(input.from.center[1], input.to.center[1], t, 'easeInOutCubic'),
      zoom: clampZoom(lerp(input.from.zoom, endZoom, t, 'easeInOutCubic')),
    };
  }

  if (preset === 'pull-back') {
    const startZoom = input.from.zoom > input.to.zoom ? input.from.zoom : input.to.zoom * 1.12;
    return {
      centerX: lerp(input.from.center[0], input.to.center[0], t, 'easeInOutCubic'),
      centerY: lerp(input.from.center[1], input.to.center[1], t, 'easeInOutCubic'),
      zoom: clampZoom(lerp(startZoom, input.to.zoom, t, 'easeInOutCubic')),
    };
  }

  if (preset === 'pan-left') {
    const endX =
      input.to.center[0] < input.from.center[0]
        ? input.to.center[0]
        : input.from.center[0] - Math.round(input.viewportWidth * 0.08);
    return {
      centerX: lerp(input.from.center[0], endX, t, 'easeInOutCubic'),
      centerY: lerp(input.from.center[1], input.to.center[1], t, 'easeInOutCubic'),
      zoom: clampZoom(lerp(input.from.zoom, input.to.zoom, t, 'easeInOutCubic')),
    };
  }

  // pan-right
  const endX =
    input.to.center[0] > input.from.center[0]
      ? input.to.center[0]
      : input.from.center[0] + Math.round(input.viewportWidth * 0.08);
  return {
    centerX: lerp(input.from.center[0], endX, t, 'easeInOutCubic'),
    centerY: lerp(input.from.center[1], input.to.center[1], t, 'easeInOutCubic'),
    zoom: clampZoom(lerp(input.from.zoom, input.to.zoom, t, 'easeInOutCubic')),
  };
}
