import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Policy gate for Issue 002:
 * - Reject floating version ranges (^, ~, *, latest, x, >=, <=) in workspace package.json files.
 * - Reject explicitly prohibited dependencies per ARCHITECTURE.md & AGENTS.md.
 */
const ROOT = resolve(import.meta.dirname, '..');

const DENIED_PACKAGES = [
  'remotion',
  '@remotion/renderer',
  '@remotion/cli',
  '@esotericsoftware/spine-pixi-v8',
  '@esotericsoftware/spine-core',
  'pixi-spine',
];

const FLOATING_RANGE_RE = /^(\^|~|\*|latest|next|x\b|[><=])/i;

function collectPackageJsons(root) {
  const results = [join(root, 'package.json')];
  for (const dirName of ['packages', 'apps']) {
    const dir = join(root, dirName);
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const pkgPath = join(dir, entry, 'package.json');
      try {
        if (statSync(pkgPath).isFile()) {
          results.push(pkgPath);
        }
      } catch {
        // ignore missing package.json
      }
    }
  }
  return results;
}

const errors = [];
const pkgPaths = collectPackageJsons(ROOT);

for (const pkgPath of pkgPaths) {
  const raw = readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(raw);
  const rel = pkgPath.slice(ROOT.length + 1);

  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const deps = pkg[section];
    if (!deps || typeof deps !== 'object') continue;

    for (const [name, version] of Object.entries(deps)) {
      if (DENIED_PACKAGES.includes(name)) {
        errors.push(`${rel} (${section}): prohibited dependency "${name}"`);
      }
      if (typeof version !== 'string') {
        errors.push(`${rel} (${section}): invalid version for "${name}"`);
        continue;
      }
      if (version.startsWith('workspace:')) {
        continue;
      }
      if (FLOATING_RANGE_RE.test(version.trim())) {
        errors.push(
          `${rel} (${section}): floating range "${name}": "${version}" is prohibited; pin exact version`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  console.error('Dependency policy check FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Dependency policy check passed (${pkgPaths.length} manifests verified).`);
