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

For Vietnamese explainer headings, follow the [scene library guide](EXPLAINER.md) to select a recipe, customize the objects and validate with both starter and explainer packs.

## 2. Catalog Query Examples

For [illustrated backgrounds](../README.md#illustrated-backgrounds), build both starter packs and pass both directories at every catalog, validation, lock, preview and render step. To find the approved night city, run

```bash
node apps/cli/dist/index.js assets list --pack packs/starter --pack packs/starter-v2 --kind background --tag night --json
```

Use the returned exact reference in the scene's `background` field. Leave the existing version in place for any scene that should retain its artwork.

Build both packs as above to browse [all 20 redesigned props](concepts/starter-props/README.md) alongside their originals. Select an exact version when inspecting a prop. Use [scene props](DSL.md#standalone-props) for independent placement. The [example](examples/props-v2.json) places a laptop in front of the presenters and animates a light bulb behind them.

```bash
node apps/cli/dist/index.js assets list --pack packs/starter --pack packs/starter-v2 --kind prop --json
node apps/cli/dist/index.js assets inspect starter.prop-laptop@2.0.0 --pack packs/starter --pack packs/starter-v2 --json
```

List only the 20 original icons in `packs/starter`.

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

Chart motion is automatic in preview and export. The heading and axes fade in over
0.3 seconds. Bars grow from zero in sequence while their values count up or down.
Lines draw from left to right as points and labels appear. The final chart holds
after two seconds. Short scenes compress the reveal into the first 70% of the
available frame intervals. A single-frame scene shows the complete chart.

## 4. Rights & Attribution

Every render export directory includes `NOTICES.txt` generated automatically from the locked asset packs' rights records. Before publishing externally:

- Ensure no rights entry carries `DRAFT` / `LicenseRef-OwnerDraftReview` status.
- Run `node scripts/audit-release.mjs --strict` to verify dependency pins, SBOM coverage, pack hashes, and finalized rights metadata.
- Keep `output.mp4`, `mix.wav`, `captions.srt`, `receipt.json`, and `NOTICES.txt` together for full provenance.



## 5. Example Prompt

Create a video in this repository using the asset-first workflow.

Topic: <e.g., "How SHA-256 content addressing works">
Audience: <e.g., junior software engineers>
Target duration: <e.g., 45-60 seconds>
Output directory: out/<project-name>
Speech mode: offline mock (do not call Azure Speech unless I explicitly ask)

Instructions:
1. Read docs/CREATOR_PLAYBOOK.md, docs/DSL.md, and docs/schemas/project.schema.json first.
2. Query the approved assets in packs/starter before authoring anything:
   pnpm exec tsx apps/cli/src/index.ts assets list --pack packs/starter --json
   Do NOT invent asset IDs, motions, cameras, or props that are not in the catalog.
3. Run `init` (or create out/<project-name>/project.json) and author a concise, structured script using the built-in scene templates. Keep text concise and within the 5% safe area.
4. Run the full pipeline in order using `--json`:
   - validate: pnpm exec tsx apps/cli/src/index.ts validate out/<project-name>/project.json --pack packs/starter --json
   - prepare:  pnpm exec tsx apps/cli/src/index.ts prepare out/<project-name>/project.json --pack packs/starter --json
   - lock:     pnpm exec tsx apps/cli/src/index.ts lock out/<project-name>/project.json --pack packs/starter --json
   - render:   pnpm exec tsx apps/cli/src/index.ts render <lock-path> --out out/<project-name>/render --json
   If any step fails, fix project.json (not the engine code) and re-run from validate.
5. Report:
   - Scene-by-scene summary (template, duration, narration, assets used)
   - Exact commands run and pass/fail results
   - Output artifact paths (MP4, WAV, SRT, receipt.json, NOTICES.txt)
   - Any missing tools/browsers or warnings (e.g., FFmpeg/Chrome/draft rights)
