import { PixiFactory } from 'pixi-dragonbones-runtime';
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { SHARED_PIXI_STAGE_HELPERS } from './pixi-stage-script.js';

const grid = new Function(SHARED_PIXI_STAGE_HELPERS + '\nreturn clothGrid;')() as (
  key: string, x: number, y: number, w: number, h: number,
  pose: {lift: number; leftLift: number; bend: number; compression: number; lean: number},
) => {vertices: Float32Array; indices: Uint16Array; uvs: Float32Array};

describe('presenter fabric', () => {
  it.each([
    ['body', -106, -295, 212, 315], ['body', -104, -299, 208, 281],
    ['sleeve', -41, -42, 82, 142.5], ['sleeve', -37, -39, 74, 146.6],
    ['cuff', -41, -15, 82, 45], ['forearm', -35, 0, 70, 134],
    ['shin', -57, -37, 124, 204], ['thigh', -57, -48, 116, 232], ['knee', -54, -45, 114, 105],
  ] as const)('%s keeps UVs and triangle winding under load', (key, x, y, w, h) => {
    const frame = new Texture({source: Texture.WHITE.source});
    const skin = new Function('PixiFactory', 'frame', SHARED_PIXI_STAGE_HELPERS + `
      return (key, g, pose, rest) => skinStrip(frame, frame, key, g, pose, () => rest);
    `)(PixiFactory, frame);
    const rest = grid(key, x, y, w, h, {lift: 0, leftLift: 0, bend: 0, compression: 0, lean: 0});
    expect([...rest.vertices].every((v, i) =>
      Math.abs(v - ((i % 2 ? y : x) + rest.uvs[i]! * (i % 2 ? h : w))) < 0.0001)).toBe(true);
    for (const bend of [-1, -0.5, 0.5, 1]) {
      const pose = {lift: 1, leftLift: 0, bend, compression: Math.abs(bend), lean: bend};
      const g = grid(key, x, y, w, h, pose);
      const procedural = g.vertices.slice();
      skin(key, g, pose, rest);
      const {vertices: p, indices, uvs} = g;
      expect(p).not.toEqual(procedural);
      const zero = {lift: 0, leftLift: 0, bend: 0, compression: 0, lean: 0};
      const reset = grid(key, x, y, w, h, zero);
      skin(key, reset, zero, rest);
      expect(reset.vertices.every((v, i) => Math.abs(v-rest.vertices[i]!) < 0.0001)).toBe(true);
      expect(uvs).toEqual(rest.uvs);
      expect(p).not.toEqual(rest.vertices);
      let minimum = Infinity;
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]! * 2, b = indices[i+1]! * 2, c = indices[i+2]! * 2;
        minimum = Math.min(minimum, (p[b]! - p[a]!) * (p[c+1]! - p[a+1]!) -
          (p[c]! - p[a]!) * (p[b+1]! - p[a+1]!));
      }
      expect(minimum).toBeGreaterThan(0);
    }
  });
});
