# M5 Business Rules

Version: `1.0.0-m5` | Date: `2026-12-30` | Status: Approved (implementation baseline; owner sign-off fields open in `docs/RELEASE_CHECKLIST.md`)

This document captures the business rules enforced by Milestone M5 (Issues `028–032`) per `AGENTS.md`. Each rule has a stable `BR-M5-*` identifier traceable to implementation and automated tests.

## Documented M5 Assumptions & Design Decisions

- **Repository License:** Root `LICENSE` and `package.json` retain `Apache-2.0` pending any owner decision to relicense to `MIT` (noted in `docs/ARCHITECTURE.md` §11).
- **Starter Pack Pre-Release Versioning:** Because `packs/starter` is still in pre-release draft status (`LicenseRef-OwnerDraftReview`, awaiting owner art/rights sign-off), the 20 planned props/icons from `docs/ASSETS.md` §5 are added under `1.0.0` so existing fixtures (`docs/examples/project.json`, `docs/examples/fixture-60s.json`) remain valid. Once owner-approved, `packs/starter` becomes immutable per `BR-09` and subsequent changes must bump SemVer.
- **15-Minute Benchmark Scope:** `scripts/benchmark.mjs` runs `validate`/`lock` (NFR-07) and a bounded evaluator/RSS sweep over the full 50-scene, `27,000`-frame `docs/examples/fixture-15min.json` fixture, plus cold/warm render runs on `10s` and `60s` fixtures. Full `27,000`-frame browser export is gated behind `--include-15min` to avoid unbounded wall time/disk consumption during routine checks.
- **P2 Optimization Scope (Issue 032):** Recorded as ADR-005 (`docs/adr/005-streaming-and-parallel-workers.md`) backed by M5 benchmark measurements without altering the verified M4 chunked recovery pipeline.

---

### BR-M5-001: Security & Boundary Guardrails

- **Description:** All untrusted inputs, filesystem paths, network boundaries, SSML payloads, TTS budgets, and emitted logs/receipts must pass explicit security checks before acting.
- **Business rationale:** Prevents path traversal, symlink escapes, unintended external network calls, SSML injection, runaway paid TTS spend, and accidental leakage of secrets or creator dialogue.
- **Source:** `docs/PRD.md` BR-03, BR-06, NFR-08, NFR-09; `docs/ROADMAP.md` Issue 028
- **Preconditions:** Engine invoked for pack build, catalog load, speech prepare, preview, or render.
- **Rule:**
  - Pack manifests and preview routes reject `..`, absolute paths, symlinks escaping `packRoot`, and disallowed extensions/MIME types.
  - Preview and render servers bind strictly to `127.0.0.1`, enforce a per-session random token (`401` when missing/invalid), set offline CSP headers, and omit wildcard CORS headers.
  - Speech requests reject DTD/entity/`<audio>`/`<script>` markup, disallowed XML control characters, invalid voice/locale values, and character budgets exceeding configured limits before invoking any transport.
  - Logs and `receipt.json` redact subscription keys and omit raw dialogue text by default.
- **Expected outcome:** Every boundary violation fails deterministically with a structured error code and zero side effects.
- **Exceptions:** None.
- **Related requirements:** Issue 028, BR-03, BR-06, NFR-08, NFR-09
- **Related tests:** `packages/asset-builder/src/builder.test.ts`, `packages/catalog/src/registry.test.ts`, `packages/speech/src/ssml.test.ts`, `packages/speech/src/azure-provider.test.ts`, `packages/renderer/src/preview/server.integration.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M5-002: Provenance, SBOM & Attribution Completeness

- **Description:** Every locked export bundle must emit a deterministic `NOTICES.txt` attribution file derived from locked packs, and release audits must verify pinned dependencies, prohibited package bans, pack hashes, and draft rights markers.
- **Business rationale:** Satisfies license transparency and pack provenance requirements before distributing rendered videos or the engine itself.
- **Source:** `docs/PRD.md` FR-12, NFR-10; `docs/ASSETS.md` §2 & §6; `docs/ROADMAP.md` Issue 028
- **Preconditions:** Valid `ProjectLock` and loaded `CatalogRegistry` for export; workspace manifests for audit.
- **Rule:**
  - `buildRenderNotices` produces sorted, deduplicated notices covering engine version/license, locked packs (`id@version`, creator, license, origin, attribution), and external FFmpeg/FFprobe host licensing notes.
  - Local private proof paths and secrets must never be written into exported `NOTICES.txt`.
  - Any rights entry containing draft/placeholder metadata (e.g., `OWNER_TO_FILL`, `pending owner review`, `LicenseRef-OwnerDraftReview`) is flagged explicitly; `scripts/audit-release.mjs --strict` exits non-zero until resolved.
  - `scripts/check-deps.mjs` rejects floating ranges and prohibited packages (`remotion`, Spine).
- **Expected outcome:** Reproducible attribution artifacts and enforceable SBOM/rights gates.
- **Exceptions:** Non-strict audit mode passes with a visible warning during pre-release development.
- **Related requirements:** Issue 028, FR-12, NFR-10
- **Related tests:** `packages/export/src/job/notices.test.ts`, `scripts/audit-release.mjs`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M5-003: Reproducible Benchmark Protocol & NFR Reporting

- **Description:** Performance and memory claims must be backed by automated, reproducible measurements recorded with host hardware/software context and compared explicitly against NFR-01..NFR-10 targets.
- **Business rationale:** Prevents speculative or unverified performance claims on Apple Silicon vs Linux CI.
- **Source:** `docs/PRD.md` §6 (NFR-01..NFR-10); `docs/ROADMAP.md` Issue 029
- **Preconditions:** Host toolchain verified via `doctor`; fixtures present (`project.json`, `fixture-60s.json`, `fixture-15min.json`).
- **Rule:**
  - Record OS, arch, release, CPU model, RAM, Node, pnpm, FFmpeg, Chromium version, and power state (when detectable).
  - Run `validate` + `lock` compile timing against the 50-scene `15min` (`27,000`-frame) fixture (NFR-07 target: `≤ 2,000 ms`).
  - Run an evaluator sweep across the `15min` timeline measuring p50/p95 `evaluateLockedFrame` duration and RSS drift.
  - Support `3` cold + `3` warm render runs for `10s` and `60s` fixtures (and optional `--include-15min` full export) reporting p50/p95 capture ms, wall ms, peak RSS, and A/V skew.
  - Any benchmark not executed must be explicitly labeled `NOT RUN` in the report.
- **Expected outcome:** Evidence-backed `docs/benchmarks/m5-mac-report.md` and machine-readable JSON receipt.
- **Exceptions:** None.
- **Related requirements:** Issue 029, NFR-01..NFR-10
- **Related tests:** `scripts/benchmark.mjs`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M5-004: Starter Pack Maturity & Release Readiness

- **Description:** The starter pack must include the planned MVP asset categories (6 backgrounds, 2 rigged presenters, 20 props/icons, 12 motion presets, 6 camera presets) built deterministically, accompanied by creator documentation and a Gate G5 release checklist.
- **Business rationale:** Enables creators and coding agents to produce complete explainers using only catalog assets without editing engine source code.
- **Source:** `docs/ASSETS.md` §5; `docs/ROADMAP.md` Issues 030 & 031
- **Preconditions:** Starter pack generator produces PNG assets with valid alpha/bounds and rights entries.
- **Rule:**
  - Rebuilding `packs/starter` produces identical SHA-256 catalog hashes for unchanged inputs.
  - All `20` props/icons are queryable via `video assets list --kind prop --json` with stable sorting, normalized anchors, explicit bounds, and `commercialVideo: true`.
  - Root `README.md`, `docs/CREATOR_PLAYBOOK.md`, and `docs/RELEASE_CHECKLIST.md` document verified commands and explicit owner sign-off gates.
- **Expected outcome:** Complete, discoverable starter pack and reproducible onboarding/release docs.
- **Exceptions:** Art style and final rights approval remain explicit owner sign-off items in `docs/RELEASE_CHECKLIST.md`.
- **Related requirements:** Issues 030, 031
- **Related tests:** `video assets build packs/starter --json`, `video assets list --pack packs/starter --kind prop --json`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M5-005: Optimization ADR Gate (P2)

- **Description:** Architectural optimizations such as raw RGBA pipe streaming, multi-worker parallel chunk rendering, or advanced IK/mesh rigs require a benchmark-backed ADR before implementation and must preserve M4 crash-recovery guarantees.
- **Business rationale:** Avoids premature complexity and regressions in atomic chunk recovery and bounded RSS (NFR-04).
- **Source:** `docs/ROADMAP.md` Issue 032
- **Preconditions:** M5 benchmark measurements collected.
- **Rule:**
  - Evaluate alternatives against measured bottlenecks (capture latency, PNG disk I/O, FFmpeg encode time, peak RSS).
  - Document trade-offs, recovery impact, and recommended trigger thresholds in `docs/adr/005-streaming-and-parallel-workers.md`.
- **Expected outcome:** Clear, evidence-backed decision record for Phase 2 engineering.
- **Exceptions:** None.
- **Related requirements:** Issue 032
- **Related tests:** Documentation review
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved
