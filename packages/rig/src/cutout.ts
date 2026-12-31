/** Source pixels, followed by a destination rectangle relative to the parent bone. */
export type CutoutFrame = readonly [
  page: number, x: number, y: number, width: number, height: number,
  left: number, top: number, drawWidth: number, drawHeight: number,
];

export interface CutoutSkin {
  readonly id: string;
  readonly skeleton: string;
  readonly textures: readonly string[];
  readonly flipFoot: boolean;
  readonly frames: Readonly<Record<string, CutoutFrame>>;
}

export type CutoutSkins = Readonly<Record<string, CutoutSkin>>;

export function textureKey(ref: string, page: number): string {
  return `${ref}#${page}`;
}
