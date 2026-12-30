import type { Frame } from '@video-ai-engine/contracts';

export * from './stage/evaluator.js';
export * from './stage/locked-evaluator.js';

export interface SpikeCardState {
  readonly frame: Frame;
  readonly barX: number;
  readonly pulseScale: number;
  readonly label: string;
}

/**
 * Pure deterministic test-card evaluator for Issue 004.
 * Output depends solely on frame index and dimensions — never wall-clock time.
 */
export function evaluateSpikeCard(
  frame: Frame,
  totalFrames: number,
  width: number,
): SpikeCardState {
  const safeTotal = Math.max(1, totalFrames - 1);
  const t = Math.min(1, Math.max(0, frame / safeTotal));
  const margin = width * 0.08;
  const barX = margin + (width - margin * 2 - 120) * t;
  const pulseScale = 0.9 + 0.2 * Math.sin(t * Math.PI * 2);
  return {
    frame,
    barX,
    pulseScale,
    label: `FRAME ${String(frame).padStart(4, '0')} / ${String(totalFrames - 1).padStart(4, '0')}`,
  };
}
