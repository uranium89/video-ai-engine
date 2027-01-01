import type { ChunkRange } from '@video-ai-engine/export';
import type { PixiRenderWorker } from '@video-ai-engine/renderer/worker/render-worker.js';

type Capture = Awaited<ReturnType<PixiRenderWorker['capture']>> & { frame: number };

/** Bound reordering to four frames per worker and let the consumer apply backpressure. */
export async function* captureBatches(
  workers: readonly Pick<PixiRenderWorker, 'capture'>[],
  range: ChunkRange,
  signal: AbortSignal,
): AsyncGenerator<Capture[]> {
  if (!workers.length) throw new Error('Frame capture requires a worker.');
  const batchSize = workers.length * 4;
  for (let start = range.startFrame; start < range.endFrame; start += batchSize) {
    const end = Math.min(start + batchSize, range.endFrame);
    const batch: Capture[] = [];
    let next = start;
    let failed = false;
    const results = await Promise.allSettled(workers.map(async (worker) => {
      while (!failed && next < end) {
        signal.throwIfAborted();
        const frame = next++;
        try {
          batch[frame - start] = { frame, ...await worker.capture(frame, signal) };
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    }));
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
    }
    signal.throwIfAborted();
    yield batch;
  }
}
