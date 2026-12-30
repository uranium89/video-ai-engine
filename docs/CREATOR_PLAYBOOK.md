# Creator & Agent Playbook

Guide for producing deterministic 2D explainer videos using the catalog-first workflow without editing engine source code.

## 1. End-to-End Workflow

1. **Check host environment:** `pnpm video:doctor`
2. **Initialize a project:** `pnpm exec tsx apps/cli/src/index.ts init <dir>`
3. **Discover approved assets:** query the catalog (`assets list` / `assets inspect`) — never invent asset IDs.
4. **Author declarative scene JSON:** follow [`docs/schemas/project.schema.json`](schemas/project.schema.json) and [`docs/DSL.md`](DSL.md).
5. **Validate source:** `pnpm exec tsx apps/cli/src/index.ts validate <project.json> --pack packs/starter --json`
6. **Prepare speech (offline mock or opt-in Azure):** `pnpm exec tsx apps/cli/src/index.ts prepare <project.json> --cache .cache/speech`
7. **Compile immutable lock:** `pnpm exec tsx apps/cli/src/index.ts lock <project.json> --pack packs/starter --cache .cache/speech --out out/project.lock.json`
8. **Preview offline:** `pnpm exec tsx apps/cli/src/index.ts preview out/project.lock.json --pack packs/starter`
9. **Render & verify:** `pnpm exec tsx apps/cli/src/index.ts render out/project.lock.json --pack packs/starter --cache .cache/speech --out out/export`
10. **Resume or cancel if interrupted:** `resume <jobDir>` / `cancel <jobDir>`

## 2. Catalog Query Examples

List all props (20 icons in `packs/starter`):

```bash
pnpm exec tsx apps/cli/src/index.ts assets list --pack packs/starter --kind prop --json
```

Filter by tag (e.g., finance assets):

```bash
pnpm exec tsx apps/cli/src/index.ts assets list --pack packs/starter --tag finance --json
```

Inspect a single asset's exact reference, bounds, skeleton, rights, and SHA-256 hash:

```bash
pnpm exec tsx apps/cli/src/index.ts assets inspect starter.presenter-a@1.0.0 --pack packs/starter --json
```

## 3. Template Selection Guide

All 6 templates enforce declarative input validation and 5% safe-area margins:

| Template | Best for | Key content fields |
|---|---|---|
| `title` | Chapter openers & intros | `heading`, optional `body` |
| `presenter` | Single host + key message panel | `heading`, optional `body`, 1 actor |
| `dialogue` | Two-character Q&A | `heading`, 2 actors (auto-checked spacing) |
| `chart` | Real numeric bar/line visualizations | `heading`, `yLabel`, `unit`, `chartType`, `series[]` |
| `comparison` | Side-by-side metric comparison | `heading`, `items[2]` (matching units required) |
| `diagram` | Concept/pipeline flow (≤12 nodes) | `heading`, `nodes[]`, `edges[]` |

## 4. Rights & Attribution

Every render export directory includes `NOTICES.txt` generated automatically from the locked asset packs' rights records. Before publishing externally:

- Ensure no rights entry carries `DRAFT` / `LicenseRef-OwnerDraftReview` status.
- Run `node scripts/audit-release.mjs --strict` to verify dependency pins, SBOM coverage, pack hashes, and finalized rights metadata.
- Keep `output.mp4`, `mix.wav`, `captions.srt`, `receipt.json`, and `NOTICES.txt` together for full provenance.
