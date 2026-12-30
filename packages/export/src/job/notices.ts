export interface NoticeRightsRecord {
  readonly packId: string;
  readonly packVersion: string;
  readonly rightsId: string;
  readonly origin: string;
  readonly creator: string;
  readonly license: string;
  readonly commercialVideo: boolean;
  readonly redistributeSource: boolean;
  readonly redistributeRuntime: boolean;
  readonly attribution?: string;
}

export interface BuildRenderNoticesOptions {
  readonly engineName?: string;
  readonly engineVersion?: string;
  readonly engineLicense?: string;
  readonly projectId: string;
  readonly lockHash: string;
  readonly rights: readonly NoticeRightsRecord[];
}

export interface BuildRenderNoticesResult {
  readonly text: string;
  readonly hasDraftOrPlaceholderRights: boolean;
  readonly draftWarnings: readonly string[];
}

const PLACEHOLDER_RE = /(OWNER_TO_FILL|pending owner review|LicenseRef-OwnerDraftReview|TODO)/i;

/**
 * Checks whether a rights record contains draft or placeholder metadata
 * that must be resolved before final release sign-off (BR-M5-002).
 */
export function isPlaceholderRightsRecord(record: NoticeRightsRecord): boolean {
  return (
    PLACEHOLDER_RE.test(record.creator) ||
    PLACEHOLDER_RE.test(record.license) ||
    record.creator.trim().length === 0
  );
}

/**
 * Generates deterministic, redacted attribution & license notices for an export bundle.
 * Never includes private local proof paths, API keys, or dialogue text.
 * Traces to BR-M5-002, FR-12, NFR-10.
 */
export function buildRenderNotices(options: BuildRenderNoticesOptions): BuildRenderNoticesResult {
  const engineName = options.engineName ?? 'PixiJS AI Video Engine';
  const engineVersion = options.engineVersion ?? '0.1.0';
  const engineLicense = options.engineLicense ?? 'Apache-2.0';

  const seen = new Set<string>();
  const sortedRights: NoticeRightsRecord[] = [];
  for (const record of options.rights) {
    const key = `${record.packId}@${record.packVersion}#${record.rightsId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sortedRights.push(record);
  }
  sortedRights.sort((a, b) => {
    const aKey = `${a.packId}@${a.packVersion}#${a.rightsId}`;
    const bKey = `${b.packId}@${b.packVersion}#${b.rightsId}`;
    return aKey.localeCompare(bKey);
  });

  const draftWarnings: string[] = [];
  const lines: string[] = [
    `${engineName} — Export Notices & Attribution`,
    `Engine: ${engineName}@${engineVersion} (${engineLicense})`,
    `Project: ${options.projectId}`,
    `Lock Hash: ${options.lockHash}`,
    '',
    '## Locked Asset Pack Rights',
    '',
  ];

  if (sortedRights.length === 0) {
    lines.push('No external pack rights records attached.');
    lines.push('');
  } else {
    for (const r of sortedRights) {
      const isDraft = isPlaceholderRightsRecord(r);
      if (isDraft) {
        draftWarnings.push(
          `${r.packId}@${r.packVersion} (${r.rightsId}): draft/placeholder rights metadata (${r.license})`,
        );
      }
      lines.push(`### ${r.packId}@${r.packVersion} — ${r.rightsId}`);
      lines.push(`- Origin: ${r.origin}`);
      lines.push(`- Creator: ${r.creator}`);
      lines.push(`- License: ${r.license}`);
      lines.push(`- Commercial video: ${r.commercialVideo ? 'yes' : 'no'}`);
      lines.push(`- Redistribute source: ${r.redistributeSource ? 'yes' : 'no'}`);
      lines.push(`- Redistribute runtime: ${r.redistributeRuntime ? 'yes' : 'no'}`);
      if (r.attribution && r.attribution.trim().length > 0) {
        lines.push(`- Attribution: ${r.attribution.trim()}`);
      }
      if (isDraft) {
        lines.push('- Status: DRAFT (requires owner review before public release)');
      }
      lines.push('');
    }
  }

  lines.push('## External Host Tools (Not Bundled)');
  lines.push(
    '- FFmpeg / FFprobe: invoked as external host processes via child_process.spawn. Host build license applies (LGPL default; GPL if built with --enable-gpl).',
  );
  lines.push('');

  return {
    text: `${lines.join('\n')}`,
    hasDraftOrPlaceholderRights: draftWarnings.length > 0,
    draftWarnings,
  };
}
