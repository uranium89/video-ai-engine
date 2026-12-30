import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Release & security audit script (Issue 028 / BR-M5-002).
 * - Checks all workspace direct deps appear in docs/security/sbom-baseline.md and THIRD_PARTY_NOTICES.txt
 * - Verifies SHA-256 digests of built pack dist manifests
 * - Flags draft/placeholder rights metadata (fails when --strict is passed)
 */
const ROOT = resolve(import.meta.dirname, '..');
const STRICT = process.argv.includes('--strict');
const PLACEHOLDER_RE = /(OWNER_TO_FILL|pending owner review|LicenseRef-OwnerDraftReview|TODO)/i;

const errors = [];
const warnings = [];

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function collectPackageJsons(root) {
  const results = [join(root, 'package.json')];
  for (const dirName of ['packages', 'apps']) {
    const dir = join(root, dirName);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const pkgPath = join(dir, entry, 'package.json');
      if (existsSync(pkgPath) && statSync(pkgPath).isFile()) {
        results.push(pkgPath);
      }
    }
  }
  return results;
}

// 1. Audit SBOM & THIRD_PARTY_NOTICES coverage
const sbomPath = join(ROOT, 'docs/security/sbom-baseline.md');
const noticesPath = join(ROOT, 'THIRD_PARTY_NOTICES.txt');
const sbomText = existsSync(sbomPath) ? readFileSync(sbomPath, 'utf8') : '';
const noticesText = existsSync(noticesPath) ? readFileSync(noticesPath, 'utf8') : '';

if (!sbomText) errors.push('Missing docs/security/sbom-baseline.md');
if (!noticesText) errors.push('Missing THIRD_PARTY_NOTICES.txt');

const directDeps = new Map();
for (const pkgPath of collectPackageJsons(ROOT)) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  for (const section of ['dependencies', 'devDependencies']) {
    const deps = pkg[section];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, version] of Object.entries(deps)) {
      if (typeof version === 'string' && !version.startsWith('workspace:')) {
        directDeps.set(name, version);
      }
    }
  }
}

for (const [name, version] of directDeps.entries()) {
  if (sbomText && (!sbomText.includes(`\`${name}\``) || !sbomText.includes(`\`${version}\``))) {
    errors.push(`SBOM missing pinned dependency: ${name}@${version}`);
  }
  if (noticesText && !noticesText.includes(`${name}@${version}`)) {
    errors.push(`THIRD_PARTY_NOTICES.txt missing: ${name}@${version}`);
  }
}

// 2. Audit packs (manifest, dist hashes, draft rights)
const packsDir = join(ROOT, 'packs');
if (existsSync(packsDir)) {
  for (const packName of readdirSync(packsDir).sort()) {
    const packRoot = join(packsDir, packName);
    const manifestPath = join(packRoot, 'pack.json');
    if (!existsSync(manifestPath)) continue;

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const r of manifest.rights ?? []) {
      const isDraft = PLACEHOLDER_RE.test(r.creator ?? '') || PLACEHOLDER_RE.test(r.license ?? '');
      if (isDraft) {
        const msg = `Pack ${manifest.id}@${manifest.version} rights "${r.id}" contains draft/placeholder metadata (${r.license})`;
        if (STRICT) errors.push(msg);
        else warnings.push(msg);
      }
    }

    const catalogPath = join(packRoot, 'dist/catalog.json');
    if (!existsSync(catalogPath)) {
      warnings.push(`Pack ${manifest.id}@${manifest.version} has no built dist/catalog.json`);
      continue;
    }

    const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
    for (const [relKey, fileInfo] of Object.entries(catalog.files ?? {})) {
      const relPath = fileInfo.path ?? fileInfo.distPath;
      const absFile = relPath.startsWith('dist/')
        ? join(packRoot, relPath)
        : join(packRoot, 'dist', relPath);
      if (!existsSync(absFile)) {
        errors.push(`Pack ${manifest.id}@${manifest.version} missing dist file: ${relKey} -> ${relPath}`);
        continue;
      }
      const actualHash = sha256File(absFile);
      if (actualHash !== fileInfo.sha256) {
        errors.push(`Pack ${manifest.id}@${manifest.version} hash mismatch for ${relKey}`);
      }
    }
  }
}

for (const w of warnings) {
  console.warn(`WARN: ${w}`);
}

if (errors.length > 0) {
  console.error('Release audit FAILED:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `Release audit passed (${directDeps.size} direct deps checked, ${warnings.length} warning(s), strict=${String(STRICT)}).`,
);
