import type { LockedPrimitiveBase, LockedSceneRecord } from '@video-ai-engine/contracts';

function clamp(t: number): number {
  return Math.min(1, Math.max(0, t));
}

function smooth(progress: number): number {
  const t = clamp(progress);
  return t * t * (3 - 2 * t);
}

function countValue(text: string, progress: number): string {
  if (progress === 1) return text;
  const value = Number(text) * progress;
  const decimals = text.split('.')[1]?.length ?? 0;
  return String(Number(/e/i.test(text) ? value.toPrecision(3) : value.toFixed(decimals)));
}

// Use the chart template's stable IDs so existing locks animate without regeneration.
export function sampleChart(scene: LockedSceneRecord, frame: number, fps: number): readonly LockedPrimitiveBase[] {
  const end = Math.min(2 * fps, Math.ceil((scene.durationFrames - 1) * 0.7));
  if (frame >= end) return scene.primitives;

  const prefix = scene.id + ':';
  const parts = new Map(scene.primitives.map(p => [p.id.slice(prefix.length), p]));
  const baseline = Number(parts.get('axis:x')?.y1);
  if (!Number.isFinite(baseline)) return scene.primitives;
  const count = [...parts.keys()].filter(key => /^(bar|point):\d+$/.test(key)).length;
  const time = frame / end;
  const reveal = clamp((time - 0.15) / 0.85);
  const segments = Math.max(0, count - 1);
  const cursor = smooth(reveal / 0.85) * segments;

  return scene.primitives.map(p => {
    const key = p.id.slice(prefix.length);
    if (key === 'heading' || key.startsWith('axis:')) {
      return { ...p, chartAlpha: smooth(time / 0.15) };
    }
    const [role, index, field] = key.split(':');
    const i = Number(index);
    if (role === 'bar') {
      const bar = parts.get('bar:' + i);
      if (!bar) return p;
      const stagger = count > 1 ? 0.45 : 0;
      const phase = (reveal - stagger * i / Math.max(1, count - 1)) / (1 - stagger);
      const progress = smooth(phase);
      const chartAlpha = smooth(phase * 4);
      if (field === 'label') return { ...p, chartAlpha };
      const height = Number(bar.height) * progress;
      const offset = Number(bar.height) - height;
      if (field === 'value') {
        const text = countValue(String(p.text), progress);
        return { ...p, chartAlpha, text, y: Number(p.y) + (Number(p.text) < 0 ? -offset : offset) };
      }
      const y = baseline + (Number(bar.y) - baseline) * progress;
      return { ...p, y, height, chartAlpha: progress === 0 ? 0 : 1 };
    }
    if (role === 'line') {
      const t = clamp(cursor - i);
      return {
        ...p, chartAlpha: t === 0 ? 0 : 1,
        x2: Number(p.x1) + (Number(p.x2) - Number(p.x1)) * t,
        y2: Number(p.y1) + (Number(p.y2) - Number(p.y1)) * t,
      };
    }
    if (role === 'point') {
      // Invert smoothstep to start each point exactly when the line reaches it.
      const arrival = segments ? 0.85 * (0.5 - Math.sin(Math.asin(1 - 2 * i / segments) / 3)) : 0;
      const progress = smooth((reveal - arrival) / (segments ? 0.15 : 1));
      if (field === 'label') return { ...p, chartAlpha: progress };
      return { ...p, radius: Number(p.radius) * progress, chartAlpha: progress === 0 ? 0 : 1 };
    }
    return p;
  });
}
