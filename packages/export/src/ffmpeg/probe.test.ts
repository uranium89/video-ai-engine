import { describe, expect, it, vi } from 'vitest';
import { runBinary } from './exec.js';
import { verifyMp4 } from './probe.js';

vi.mock('./exec.js', () => ({ runBinary: vi.fn() }));

describe('BR-M4-005 frame verification', () => {
  it.each([
    [300, 30_000],
    [27_000, 270_000],
    [300_000, 1_800_000],
  ])('allows a bounded decode timeout for %i frames and reports probe failure', async (expectedFrames, timeoutMs) => {
    vi.mocked(runBinary).mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'decode failed' });
    const result = await verifyMp4(import.meta.filename, {
      expectedFrames, expectedWidth: 1920, expectedHeight: 1080, expectedFps: 30,
    });
    expect(runBinary).toHaveBeenLastCalledWith(
      'ffprobe', expect.arrayContaining(['-count_frames']), { timeoutMs },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(['ffprobe failed (1): decode failed']);
  });
});
