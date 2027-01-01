import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { captureBatches } from './capture-batches.js';

describe('BR-M4-004 parallel capture', () => {
  const range = { id: '000010-000020', startFrame: 10, endFrame: 21 };

  it('orders out-of-order captures, including a partial final batch', async () => {
    const workers = [5, 0].map((ms) => ({
      async capture(frame: number) {
        await delay(ms);
        return { png: Buffer.from([frame]), captureMs: ms };
      },
    }));
    const frames: number[] = [];
    for await (const batch of captureBatches(workers, range, new AbortController().signal)) {
      for (const item of batch) {
        expect(item.png[0]).toBe(item.frame);
        frames.push(item.frame);
      }
    }
    expect(frames).toEqual(Array.from({ length: 11 }, (_, i) => i + 10));
  });

  it('never yields partial results on failure or cancellation', async () => {
    const controller = new AbortController();
    const workers = [{ async capture(): Promise<never> { throw new Error('context lost'); } }];
    await expect(captureBatches(workers, range, controller.signal).next()).rejects.toThrow('context lost');
    controller.abort(new Error('canceled'));
    await expect(captureBatches(workers, range, controller.signal).next()).rejects.toThrow('canceled');
  });
});
