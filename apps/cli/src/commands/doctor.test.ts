import { describe, expect, it } from 'vitest';
import { runDoctor } from './doctor.js';

describe('cli/doctor', () => {
  it('never leaks Azure secret values in report', async () => {
    const prevKey = process.env.AZURE_SPEECH_KEY;
    const prevRegion = process.env.AZURE_SPEECH_REGION;
    const sentinel = 'SECRET_SENTINEL_DO_NOT_LEAK_12345';
    process.env.AZURE_SPEECH_KEY = sentinel;
    process.env.AZURE_SPEECH_REGION = 'southeastasia';
    try {
      const report = await runDoctor();
      expect(report.credentials.azureSpeechKeyPresent).toBe(true);
      expect(report.credentials.azureSpeechRegionPresent).toBe(true);
      expect(JSON.stringify(report)).not.toContain(sentinel);
    } finally {
      if (prevKey === undefined) delete process.env.AZURE_SPEECH_KEY;
      else process.env.AZURE_SPEECH_KEY = prevKey;
      if (prevRegion === undefined) delete process.env.AZURE_SPEECH_REGION;
      else process.env.AZURE_SPEECH_REGION = prevRegion;
    }
  });
});
