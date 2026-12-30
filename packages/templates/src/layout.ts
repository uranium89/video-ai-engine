import { TemplateOverflowError, type SafeBox } from './primitives.js';

/**
 * Computes 5% safe margins scaled relative to 1920x1080 per docs/DSL.md §2 & BR-M2-006.
 */
export function computeSafeBox(width: number, height: number): SafeBox {
  const marginX = Math.round(width * 0.05);
  const marginY = Math.round(height * 0.05);
  return {
    x: marginX,
    y: marginY,
    width: width - marginX * 2,
    height: height - marginY * 2,
    scale: width / 1920,
  };
}

/**
 * Conservative text width estimator (approx 0.56 em per character) to detect overflow
 * without requiring browser DOM measurements.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.56;
}

/**
 * Shrinks font size down to `minFontSize` to fit inside `maxWidth * maxLines`;
 * throws TEMPLATE_OVERFLOW if still overflowing (BR-M2-006).
 */
export function fitTextFontSize(
  text: string,
  preferredFontSize: number,
  minFontSize: number,
  maxWidth: number,
  maxLines: number,
  path: string,
): number {
  const capacity = maxWidth * Math.max(1, maxLines);
  let size = preferredFontSize;
  while (size >= minFontSize) {
    if (estimateTextWidth(text, size) <= capacity) {
      return Math.round(size);
    }
    size -= 2;
  }
  if (estimateTextWidth(text, minFontSize) <= capacity) {
    return Math.round(minFontSize);
  }
  throw new TemplateOverflowError(
    `Text "${text.slice(0, 32)}..." overflows safe box (${maxWidth}px x ${maxLines} lines) even at min ${minFontSize}px.`,
    path,
  );
}
