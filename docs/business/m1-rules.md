# M1 Business Rules

Version: `1.0.0-m1` | Date: `2026-12-30` | Status: Approved (with documented M1 defaults)

This document captures the business rules enforced by Milestone M1 (Issues `006–013`) per `AGENTS.md`. Each rule has a stable `BR-M1-*` identifier traceable to implementation and automated tests.

## Documented M1 Assumptions & Limitations

- **Font (Issue 010):** Zero-binary-download M1 default uses deterministic font readiness (`document.fonts.ready`) and a fixed sans-serif/monospace stack. Bundling a pinned OFL WOFF2 font is deferred to M2.
- **Seed Art (Issue 011):** Original geometric placeholder PNGs generated locally by `scripts/generate-seed-pack.mjs` (`rightsId: "original-m1-placeholder"`). Test-only until owner signs off final starter pack art style.
- **License:** Workspace manifests use `Apache-2.0` to match root `LICENSE` until owner confirms any change to `MIT`.
- **Provisional Compile Object (Issue 013):** `render-slice` emits a provisional compile plan (`provisional: true`). Canonical immutable lock compilation replaces it in M2 Issue 019.
- **WebGPU Fallback:** Headless Chromium on macOS currently resolves `webgl` (SwiftShader) when requesting `webgpu`. Implicit fallback is prohibited (`BACKEND_UNAVAILABLE`); callers must pass `--allow-fallback` explicitly.

---

### BR-M1-001: Strict Source Structural Validation

- **Description:** Every source project JSON must pass Ajv 2020-12 strict validation against `docs/schemas/project.schema.json`.
- **Business rationale:** Prevents malformed, coerced, or injected fields from entering the compiler or renderer.
- **Source:** `docs/DSL.md` §1
- **Preconditions:** Input is parsed JSON value (raw size ≤ 10 MiB).
- **Rule:** Validate with `strict: true`, `allErrors: true`, `coerceTypes: false`, `useDefaults: false`, `removeAdditional: false`, and `ajv-formats`. Reject unknown properties, non-finite numbers (`NaN`, `±Infinity`), invalid enums/patterns, and oversized payloads.
- **Expected outcome:** Valid fixtures return `{ valid: true, errors: [], warnings: [] }`. Invalid inputs return `SCHEMA_INVALID` (or `RESOURCE_LIMIT` for >10 MiB) with JSON Pointer `path` and actionable `hint`.
- **Exceptions:** None.
- **Examples:** `docs/examples/project.json` passes; `profile.width: 1921` (odd) fails at `/profile/width` with `SCHEMA_INVALID`.
- **Related requirements:** Issue 006
- **Related tests:** `packages/contracts/src/schema.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-002: Rational Frame and Sample Clock

- **Description:** Timeline and audio conversions use integer frames with half-open intervals `[start, end)` and `BigInt` rational arithmetic at 48 kHz and 100 ns Azure ticks.
- **Business rationale:** Eliminates floating-point drift across 24/30/60 fps timelines and guarantees exact audio/video sample alignment.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ANIMATION.md` §1
- **Preconditions:** `frame >= 0`, `ticks >= 0`, `fps ∈ {24, 30, 60}`, safe integer bounds.
- **Rule:**
  - Clip/frame sample start = `floor(frame * 48000 / fps)`
  - Event sample offset = `round(ticks * 48000 / 10_000_000)` (half away from zero)
  - Event frame offset = `ceil(ticks * fps / 10_000_000)`
  - Event frame = `clipStartFrame + ceil(ticks * fps / 10_000_000)`
  - Total audio samples = `floor(totalFrames * 48000 / fps)`
- **Expected outcome:** Identical integer outputs regardless of seek order or repetition.
- **Exceptions:** Negative or non-finite inputs throw `RangeError`.
- **Examples:** At `fps = 30`, `frame = 1` → sample `1600`; `ticks = 10_000_000` (1 s) → sample `48000`, frame offset `30`.
- **Related requirements:** Issue 007
- **Related tests:** `packages/timeline/src/clock.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-003: Catalog Integrity, Path Containment, and Rights

- **Description:** Asset packs must validate strictly, resolve in an acyclic exact-SemVer dependency DAG, pass path containment and SHA-256 integrity checks, and grant `commercialVideo` rights for video export.
- **Business rationale:** Protects the local workspace from untrusted packs, corrupted assets, path traversal, and unlicensed content usage.
- **Source:** `docs/ASSETS.md` §2–3
- **Preconditions:** Pack directory contains `pack.json` and optionally `dist/catalog.json`.
- **Rule:**
  - Refs match exact `pack.asset@x.y.z` (no SemVer ranges).
  - Duplicate `id@version` across loaded packs fails with `DUPLICATE_ID`.
  - Symlinks, absolute paths, `..` traversal, or `realpath` escaping pack root fail with `INTEGRITY_FAILED`.
  - Dist asset SHA-256 mismatch fails with `INTEGRITY_FAILED`.
  - Circular or missing pack dependencies fail with `INTEGRITY_FAILED` / `UNKNOWN_ASSET`.
  - Missing `rightsId` or `commercialVideo !== true` (when required) fails with `RIGHTS_DENIED`.
- **Expected outcome:** Registry exposes deterministic `resolve`, `list` (sorted by `ref`), and `inspect`.
- **Exceptions:** None.
- **Examples:** `starter.presenter-a@1.0.0` resolves in `packs/seed-m1`; `starter.presenter-a@^1.0.0` is rejected.
- **Related requirements:** Issues 008, 011
- **Related tests:** `packages/catalog/src/registry.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-004: Semantic Validation and Interval Sweep

- **Description:** Structurally valid projects must pass cross-field, catalog, rig compatibility, interval non-overlap, template content, and prepared speech fit validation.
- **Business rationale:** Ensures every compiled timeline is self-consistent, conflict-free, and within safety/resource budgets before rendering.
- **Source:** `docs/DSL.md` §2–3
- **Preconditions:** Project has passed `BR-M1-001` and catalog is loaded.
- **Rule:**
  - Profile dimensions must be even, 16:9 MVP aspect ratio (tolerance for integer rounding: `Math.abs(width * 9 - height * 16) <= 16`), and total duration ≤ 30 min (`totalFrames <= 30 * 60 * fps`).
  - Unique scene IDs globally; unique actor IDs per scene (`DUPLICATE_ID`).
  - Asset refs resolve with matching kind (`background`, `character`, `motion`, `effect`) and compatible skeleton version (`UNKNOWN_ASSET`, `RIG_INCOMPATIBLE`, `RIGHTS_DENIED`).
  - Track targets (`motions`, `expressions`, `speech`) must reference declared scene actors (`UNKNOWN_TARGET`).
  - Local intervals `[startFrame, startFrame + durationFrames)` must lie within `[0, scene.durationFrames]` (`RANGE_INVALID`).
  - Sorted interval sweep rejects overlapping base `motions` per actor, `expressions` per actor, and `speech` scene-wide (`TRACK_OVERLAP`). Adjacent `[0, 60)` and `[60, 120)` are allowed.
  - Scene 0 transition must be `cut` with `durationFrames === 0`; subsequent non-cut transitions must satisfy `durationFrames <= scene.durationFrames` (`RANGE_INVALID`).
  - Camera range must fit within scene; zoom in `[0.25, 4]`.
  - Template content rules: `comparison` items share the same `unit`; `chart` series labels unique; `diagram` node IDs unique and edges reference existing nodes.
  - Prepared speech: `actualSamples <= allocatedSamples` (`SPEECH_OVERRUN`); `lipSync: true` with empty visemes fails (`VISEME_MISSING`).
  - Output node estimate within budget (`RESOURCE_LIMIT`).
- **Expected outcome:** Returns sorted `ValidationReport`.
- **Exceptions:** Optional `allowedVoices` check emits `VOICE_UNSUPPORTED` when specified.
- **Related requirements:** Issue 009
- **Related tests:** `packages/compiler/src/semantic.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-005: Deterministic Error Sorting and Redaction

- **Description:** All diagnostics are deterministically sorted and omit secrets or raw external payloads.
- **Business rationale:** Enables reproducible CI checks and predictable agent self-correction loops.
- **Source:** `docs/DSL.md` §4
- **Rule:** Sort diagnostics by `(path ?? '', code, message)` using `sortDiagnostics`.
- **Related requirements:** Issues 006, 009
- **Related tests:** `packages/contracts/src/errors.test.ts`, `packages/contracts/src/schema.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-006: Pure Fixed-Clock Renderer and No Hidden Fallback

- **Description:** Renderer evaluates scene state strictly as a pure function of `(plan, frame)` without wall-clock ticks, resets display properties each frame, and rejects unintended GPU/backend fallback.
- **Business rationale:** Guarantees seek-invariant, reproducible frames and honest hardware capability reporting.
- **Source:** `docs/ARCHITECTURE.md` §6, `docs/ANIMATION.md` §1
- **Rule:** No Pixi ticker (`autoStart: false`), no `Date.now()` / `requestAnimationFrame` delta. If `resolvedBackend !== requestedBackend` or `isFallback === true`, abort with `BACKEND_UNAVAILABLE` unless `allowFallback: true` is explicitly passed.
- **Related requirements:** Issues 010, 013
- **Related tests:** `packages/renderer/src/stage/evaluator.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-007: Offline Mock Speech and Content-Addressed Cache

- **Description:** Mock speech synthesis is strictly offline, deterministic, 48 kHz mono 16-bit PCM, emitting monotonic word and viseme (`0..21`) timings, stored in an atomic SHA-256-verified cache.
- **Business rationale:** Unblocks M1 development and offline CI without paid API keys or network access.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ANIMATION.md` §4
- **Rule:** Cache key hashes `{ provider, voice, locale, text, lipSync, normalizerVersion }`. Cache enforces character budget, honors `AbortSignal`, writes temp files and atomically renames, and verifies `pcmHash` on read.
- **Related requirements:** Issue 012
- **Related tests:** `packages/speech/src/speech.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M1-008: Verified Vertical Slice Output

- **Description:** The M1 vertical slice compiles, renders, mixes, encodes, and `ffprobe`-verifies exactly `totalFrames` (300 frames for `docs/examples/project.json`) before committing output.
- **Business rationale:** Proves end-to-end correctness with exact A/V duration alignment and zero partial outputs.
- **Source:** `docs/ROADMAP.md` M1, `docs/ARCHITECTURE.md` §8
- **Rule:** Exact PCM length `floor(totalFrames * 48000 / fps)`, no `-shortest`, `ffprobe` confirms frame count, codec, resolution, sample rate, A/V skew, and decodable first/last frames. Output is written to staging and atomically moved into `--out`.
- **Related requirements:** Issue 013
- **Related tests:** End-to-end `render-slice` verification on `docs/examples/project.json`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved
