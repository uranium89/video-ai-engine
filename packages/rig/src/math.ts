/**
 * 2D affine matrix in column-vector convention matching canvas/Pixi:
 * | a  c  tx |   | x |   | a*x + c*y + tx |
 * | b  d  ty | * | y | = | b*x + d*y + ty |
 * | 0  0  1  |   | 1 |   |       1        |
 */
export type Mat2D = readonly [number, number, number, number, number, number];

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export const IDENTITY_MAT2D: Mat2D = [1, 0, 0, 1, 0, 0];

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Composes local transform T(x, y) * R(rotationDeg clockwise) * S(scaleX, scaleY).
 * Coordinate system: x right, y down, degrees clockwise (docs/ANIMATION.md §2).
 */
export function composeTRS(
  x: number,
  y: number,
  rotationDeg = 0,
  scaleX = 1,
  scaleY = 1,
): Mat2D {
  const r = degToRad(rotationDeg);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY, x, y];
}

/**
 * Computes matrix product parent * local.
 */
export function multiplyMat2D(parent: Mat2D, local: Mat2D): Mat2D {
  const [pa, pb, pc, pd, ptx, pty] = parent;
  const [la, lb, lc, ld, ltx, lty] = local;
  return [
    pa * la + pc * lb,
    pb * la + pd * lb,
    pa * lc + pc * ld,
    pb * lc + pd * ld,
    pa * ltx + pc * lty + ptx,
    pb * ltx + pd * lty + pty,
  ];
}

export function transformPoint(m: Mat2D, pt: Point2D): Point2D {
  return {
    x: m[0] * pt.x + m[2] * pt.y + m[4],
    y: m[1] * pt.x + m[3] * pt.y + m[5],
  };
}

export function isFiniteMat2D(m: Mat2D): boolean {
  return (
    Number.isFinite(m[0]) &&
    Number.isFinite(m[1]) &&
    Number.isFinite(m[2]) &&
    Number.isFinite(m[3]) &&
    Number.isFinite(m[4]) &&
    Number.isFinite(m[5])
  );
}
