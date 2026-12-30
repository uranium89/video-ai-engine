import type { LockedPrimitiveBase } from '@video-ai-engine/contracts';

export const TEMPLATE_EXPANDER_VERSION = '1.0.0' as const;

export interface SafeBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number; // relative to 1920x1080
}

export class TemplateOverflowError extends Error {
  readonly code = 'TEMPLATE_OVERFLOW' as const;
  readonly path: string;
  constructor(message: string, path: string) {
    super(message);
    this.name = 'TemplateOverflowError';
    this.path = path;
  }
}

export interface TextPrimitive extends LockedPrimitiveBase {
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly maxWidth: number;
  readonly text: string;
  readonly fontSize: number;
  readonly align: 'left' | 'center' | 'right';
  readonly color: string;
  readonly weight: 'normal' | 'bold';
}

export interface RectPrimitive extends LockedPrimitiveBase {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly stroke?: string;
  readonly radius?: number;
}

export interface LinePrimitive extends LockedPrimitiveBase {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stroke: string;
  readonly strokeWidth: number;
}

export interface CirclePrimitive extends LockedPrimitiveBase {
  readonly kind: 'circle';
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly fill: string;
  readonly stroke?: string;
}

export interface ActorPrimitive extends LockedPrimitiveBase {
  readonly kind: 'actor';
  readonly actorId: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface BackgroundPrimitive extends LockedPrimitiveBase {
  readonly kind: 'background';
  readonly assetRef: string;
  readonly width: number;
  readonly height: number;
}

export type ScenePrimitive =
  | BackgroundPrimitive
  | ActorPrimitive
  | RectPrimitive
  | LinePrimitive
  | CirclePrimitive
  | TextPrimitive;
