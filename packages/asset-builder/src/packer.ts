export interface AtlasInputRect {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

export interface AtlasFramePlacement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotated: false;
  readonly trimmed: false;
}

export interface AtlasLayout {
  readonly width: number;
  readonly height: number;
  readonly padding: number;
  readonly extrusion: number;
  readonly frames: readonly AtlasFramePlacement[];
}

export interface AtlasPackerOptions {
  readonly maxSize: number;
  readonly padding: number;
  readonly extrusion: number;
}

/**
 * Adapter interface for atlas packing (wraps AssetPack or deterministic shelf-packer).
 */
export interface AtlasPacker {
  readonly name: string;
  pack(rects: readonly AtlasInputRect[], options: AtlasPackerOptions): AtlasLayout;
}

/**
 * Deterministic shelf-packer per docs/ASSETS.md §3 & BR-M2-004:
 * - max 4096x4096
 * - 2px padding + 1px extrusion
 * - no rotation, no trim
 * - sorted input order for identical output
 */
export class DeterministicShelfPacker implements AtlasPacker {
  readonly name = 'deterministic-shelf-packer@1.0.0';

  pack(rects: readonly AtlasInputRect[], options: AtlasPackerOptions): AtlasLayout {
    const pad = Math.max(0, options.padding);
    const ext = Math.max(0, options.extrusion);
    const gap = pad + ext * 2;
    const maxSize = options.maxSize;

    const sorted = [...rects].sort(
      (a, b) => b.height - a.height || a.id.localeCompare(b.id),
    );

    let cursorX = pad + ext;
    let cursorY = pad + ext;
    let shelfHeight = 0;
    let maxUsedX = pad + ext;
    const frames: AtlasFramePlacement[] = [];

    for (const rect of sorted) {
      if (rect.width + gap * 2 > maxSize || rect.height + gap * 2 > maxSize) {
        throw new Error(`Sprite "${rect.id}" (${rect.width}x${rect.height}) exceeds atlas maxSize ${maxSize}.`);
      }
      if (cursorX + rect.width + ext + pad > maxSize) {
        cursorX = pad + ext;
        cursorY += shelfHeight + gap;
        shelfHeight = 0;
      }
      if (cursorY + rect.height + ext + pad > maxSize) {
        throw new Error(`Atlas overflow while packing "${rect.id}" into ${maxSize}x${maxSize}.`);
      }

      frames.push({
        id: rect.id,
        x: cursorX,
        y: cursorY,
        width: rect.width,
        height: rect.height,
        rotated: false,
        trimmed: false,
      });

      cursorX += rect.width + gap;
      maxUsedX = Math.max(maxUsedX, cursorX);
      shelfHeight = Math.max(shelfHeight, rect.height);
    }

    const totalHeight = sorted.length === 0 ? 1 : cursorY + shelfHeight + ext + pad;
    return {
      width: Math.max(1, maxUsedX),
      height: Math.max(1, totalHeight),
      padding: pad,
      extrusion: ext,
      frames: [...frames].sort((a, b) => a.id.localeCompare(b.id)),
    };
  }
}
