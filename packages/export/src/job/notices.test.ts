import { describe, expect, it } from 'vitest';
import {
  buildRenderNotices,
  isPlaceholderRightsRecord,
  type NoticeRightsRecord,
} from './notices.js';

const approvedRecord: NoticeRightsRecord = {
  packId: 'starter',
  packVersion: '1.0.0',
  rightsId: 'original-studio',
  origin: 'original',
  creator: 'Acme Studio',
  license: 'CC0-1.0',
  commercialVideo: true,
  redistributeSource: false,
  redistributeRuntime: true,
  attribution: 'Art by Acme Studio',
};

describe('buildRenderNotices (BR-M5-002)', () => {
  it('sorts and deduplicates rights records deterministically', () => {
    const beta: NoticeRightsRecord = {
      ...approvedRecord,
      packId: 'zeta',
      rightsId: 'r-2',
      attribution: 'Zeta Attribution',
    };
    const res1 = buildRenderNotices({
      projectId: 'demo',
      lockHash: 'abc123',
      rights: [beta, approvedRecord, approvedRecord],
    });
    const res2 = buildRenderNotices({
      projectId: 'demo',
      lockHash: 'abc123',
      rights: [approvedRecord, beta],
    });

    expect(res1.text).toBe(res2.text);
    expect(res1.text.indexOf('starter@1.0.0')).toBeLessThan(res1.text.indexOf('zeta@1.0.0'));
    expect(res1.text.match(/### starter@1\.0\.0/g)?.length).toBe(1);
    expect(res1.text).toContain('Attribution: Art by Acme Studio');
    expect(res1.hasDraftOrPlaceholderRights).toBe(false);
    expect(res1.draftWarnings).toEqual([]);
  });

  it('flags draft/placeholder creator or license metadata without failing generation', () => {
    const draft: NoticeRightsRecord = {
      ...approvedRecord,
      creator: 'video-ai-engine starter pack generator (pending owner review)',
      license: 'LicenseRef-OwnerDraftReview',
    };

    expect(isPlaceholderRightsRecord(draft)).toBe(true);
    const res = buildRenderNotices({
      projectId: 'demo',
      lockHash: 'def456',
      rights: [draft],
    });

    expect(res.hasDraftOrPlaceholderRights).toBe(true);
    expect(res.draftWarnings).toHaveLength(1);
    expect(res.text).toContain('Status: DRAFT');
  });

  it('does not leak arbitrary secret fields passed alongside rights records', () => {
    const recordWithExtra = {
      ...approvedRecord,
      proof: '/Users/private/secret-proof.txt',
      apiKey: 'sk-super-secret-value',
    } as NoticeRightsRecord;

    const res = buildRenderNotices({
      projectId: 'demo',
      lockHash: 'lock999',
      rights: [recordWithExtra],
    });

    expect(res.text).not.toContain('secret-proof.txt');
    expect(res.text).not.toContain('sk-super-secret-value');
  });
});
