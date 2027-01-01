# M4 Business Rules

Version: `1.0.0-m4` | Date: `2026-12-30` | Status: Approved

This document captures the business rules enforced by Milestone M4 (Issues `023–027`) per `AGENTS.md`. Each rule has a stable `BR-M4-*` identifier traceable to implementation and automated tests.

## Documented M4 Assumptions & Design Decisions

- **Default Chunk Size:** Render chunks default to `150` frames (`5s` at `30fps`, `12` chunks for the 60s fixture), configurable via `--chunk-frames`.
- **Intermediate PNG Retention:** Committed chunk PNGs remain in `<jobsDir>/<jobKey>/chunks/` after successful commit for inspection/re-encode unless `--cleanup-frames` is explicitly passed.
- **Preview Packaging:** The offline preview server lives in `packages/renderer/src/preview/server.ts` and serves `/api/frame?f=<n>` directly from the pure `evaluateLockedFrame` function in Node, guaranteeing 100% evaluator parity with the export render worker without introducing new bundler dependencies or workspace packages.
- **Backend & Encoder Policy:** `video render` defaults to `--backend webgl` (stable baseline per ADR-003) and prefers `h264_videotoolbox` when available, falling back explicitly to `libx264` only when requested or when VideoToolbox is absent (recorded in `receipt.json`). Implicit WebGPU → WebGL fallback remains forbidden unless `--allow-fallback` is passed.

---

### BR-M4-001: Immutable Job Key & State Machine

- **Description:** Every render job is identified by a canonical SHA-256 `jobKey` and progresses through a strictly validated state machine.
- **Business rationale:** Prevents stale cached chunks from being reused when lock inputs, profile, backend, encoder, or runtime versions change, and prevents mixing backends mid-job.
- **Source:** `docs/ARCHITECTURE.md` §5, `docs/PRD.md` BR-07 & FR-10, `docs/ROADMAP.md` Issue 023
- **Preconditions:** Valid `ProjectLock` and resolved render/encoder configuration.
- **Rule:**
  - `jobKey` is SHA-256 over canonical JSON `{ chunkFrames, encoder, lockHash, pixiVersion, profile, requestedBackend, resolvedBackend, browserVersion }`. Accelerated macOS WebGL jobs also include the resolved adapter so Metal and legacy software frames cannot mix. For the two starter 2.0.0 presenters, include the active rig runtime and binding revision in the key so a resumed job cannot mix mesh and DragonBones frames.
  - Valid states: `QUEUED`, `PREPARING`, `RENDERING`, `MIXING`, `ENCODING`, `VERIFYING`, `COMPLETE`, `CANCELED`, `FAILED`.
  - Allowed forward transitions follow the pipeline order; `CANCELED` and `FAILED` are terminal for an attempt.
  - `resume` creates a new attempt on the same immutable `jobKey` transitioning from `CANCELED`/`FAILED` back to `PREPARING` or `RENDERING`.
- **Expected outcome:** Deterministic job identity and audit-friendly attempt history in `journal.json`.
- **Exceptions:** Invalid state transitions throw an explicit error; mutating locked parameters requires a new job.
- **Related requirements:** Issue 023, BR-07, FR-10
- **Related tests:** `packages/export/src/job/journal.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-002: Exclusive Process Ownership & Stale Lock Detection

- **Description:** At most one active process may own and mutate a job directory at a time.
- **Business rationale:** Prevents concurrent renders or resumes from corrupting chunk manifests, journals, or staging outputs.
- **Source:** `docs/ARCHITECTURE.md` §5, `docs/ROADMAP.md` Issue 023
- **Preconditions:** Job directory exists or can be created.
- **Rule:**
  - Acquire `<jobDir>/job.lock` atomically using exclusive create (`'wx'`) storing `{ pid, startedAt, hostname, jobId }`.
  - If `job.lock` already exists, probe the recorded PID with `process.kill(pid, 0)`.
  - If the PID is alive (or returns `EPERM`), reject ownership immediately with `RESOURCE_LIMIT`.
  - Recover a stale lock only when the PID is confirmed dead (`ESRCH`), removing the stale lock and re-acquiring atomically.
- **Expected outcome:** Safe exclusive ownership across concurrent CLI invocations and clean crash recovery.
- **Exceptions:** Malformed lock files fail safely rather than stealing unknown ownership unless confirmed invalid.
- **Related requirements:** Issue 023
- **Related tests:** `packages/export/src/job/journal.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-003: Atomic Chunk Commit & Hash Integrity

- **Description:** Frame chunks are staged, checksummed, fsynced, and atomically renamed into committed storage; every resume re-verifies chunk integrity.
- **Business rationale:** Ensures crash recovery never treats half-written or tampered PNGs as valid output.
- **Source:** `docs/ARCHITECTURE.md` §5, `docs/ROADMAP.md` Issue 023
- **Preconditions:** Chunk range `[startFrame, endFrame)` is non-empty and within `[0, totalFrames)`.
- **Rule:**
  - Write chunk PNGs (`%08d.png`) and `manifest.json` (`{ startFrame, endFrame, files: [{ name, sha256, bytes }] }`) into `staging/<chunkId>/`.
  - Fsync files where supported and atomically rename `staging/<chunkId>/` to `chunks/<chunkId>/`.
  - On resume, delete leftover `staging/` directories and verify every committed chunk's manifest schema, exact frame count, file existence, byte size, and SHA-256 hash.
  - Any missing or corrupted chunk is removed and scheduled for re-render; valid chunks are skipped.
- **Expected outcome:** Deterministic resume with zero partial or corrupt chunk reuse.
- **Exceptions:** Bounded transient IO retries (`≤2` with jitter) apply only to filesystem rename/stat; integrity mismatches fail verification or trigger re-render explicitly.
- **Related requirements:** Issue 023
- **Related tests:** `packages/export/src/job/journal.test.ts`, `packages/export/src/job/pipeline.integration.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-004: Bounded Render Worker Queue, Resource Lifecycle & Context Loss

- **Description:** The Pixi v8 browser render worker processes frames with bounded pending work, scene-scoped texture lifecycle, strict offline isolation, and immediate context-loss handling.
- **Business rationale:** Keeps memory usage bounded (NFR-04), enforces deterministic frame capture, and prevents partial corrupted frames after GPU/context loss.
- **Source:** `docs/ARCHITECTURE.md` §6, `docs/ROADMAP.md` Issue 024
- **Preconditions:** Valid `ProjectLock` and allowlisted local asset files resolved from `CatalogRegistry`.
- **Rule:**
  - Default to four workers on macOS WebGL and one elsewhere. The CLI requests one frame per worker at a time and reorders batches of at most four frames per worker. All workers must agree on backend and adapter. Reuse the last PNG only when the evaluated drawing state is unchanged.
  - Preload active scene + next scene asset textures and destroy evicted textures outside that window.
  - Block all non-origin network requests and serve assets strictly over loopback `127.0.0.1` with a random per-session token.
  - Reject implicit backend fallback unless `allowFallback === true`.
  - Listen for `webglcontextlost` / WebGPU `device.lost`; fail immediately with `CONTEXT_LOST` so the caller discards the active staging chunk without committing partial frames.
  - Honor `AbortSignal` to cancel promptly and close the browser cleanly.
- **Expected outcome:** Continuous deterministic `%08d.png` capture with bounded memory and clean cancellation/error recovery.
- **Exceptions:** Unrecoverable context loss or backend mismatch fails attempt explicitly.
- **Related requirements:** Issue 024, NFR-04, NFR-08
- **Related tests:** `packages/renderer/src/stage/locked-evaluator.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-005: Disk Space Preflight, Verified Encoding & Atomic Output Commit

- **Description:** Exports check available disk space with a 20% headroom margin, encode exact-length A/V without `-shortest`, verify with FFprobe, and commit outputs atomically.
- **Business rationale:** Prevents out-of-disk crashes mid-render and guarantees no partial final MP4 is ever published.
- **Source:** `docs/ARCHITECTURE.md` §8, `docs/PRD.md` BR-08 & FR-09, `docs/ROADMAP.md` Issue 025
- **Preconditions:** Frozen speech PCM present in local cache. All chunks must be committed and verified before publication.
- **Rule:**
  - Estimate staging PNG bytes as `remainingFrames * sampledMedianBytesPerFrame`; require `availableBytes >= estimatedBytes * 1.20` (`RESOURCE_LIMIT` if insufficient).
  - Mix exact-length 48 kHz stereo `mix.wav` (`floor(totalFrames * 48000 / fps)` samples) and UTF-8 `captions.srt` from locked cues.
  - Stream ordered PNG batches to a temporary FFmpeg output during rendering. If verified chunks are reused or legacy mode is selected, materialize the continuous `%08d.png` sequence instead (hardlink preferred, copy fallback). The MIXING and ENCODING journal states remain completion barriers before verification.
  - Encode to `output.tmp.mp4` using explicit Rec.709 `yuv420p` conversion and selected single encoder (`h264_videotoolbox` or `libx264`).
  - Run FFprobe verification: codec (`h264`/`aac`), dimensions, exact frame count, `48000 Hz` audio sample rate, A/V skew within tolerance (`1/fps + 0.05s`), and decode first/last frame.
  - Write redacted `receipt.json` (no secrets, no dialogue text), then atomically rename staging output directory to the final `--out` path.
- **Expected outcome:** Complete, verified deliverable directory (`output.mp4`, `mix.wav`, `captions.srt`, `receipt.json`) with zero partial finals.
- **Exceptions:** Any FFprobe or encoding failure returns exit code `6` (`VERIFY_FAILURE`) or `5` (`RENDER_FAILURE`) leaving `--out` untouched.
- **Related requirements:** Issue 025, BR-08, FR-09, NFR-01, NFR-06
- **Related tests:** `packages/export/src/job/journal.test.ts`, `packages/export/src/job/pipeline.integration.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-006: Offline Loopback Preview Parity

- **Description:** Local preview serves a locked project over `127.0.0.1` protected by a random session token and strict offline CSP, driven by the exact same `evaluateLockedFrame` evaluator as export.
- **Business rationale:** Guarantees visual and state parity between creator review and final export while enforcing security boundaries.
- **Source:** `docs/ARCHITECTURE.md` §9, `docs/PRD.md` FR-08, `docs/ROADMAP.md` Issue 026
- **Preconditions:** Valid `ProjectLock` and catalog pack.
- **Rule:**
  - Bind strictly to `127.0.0.1`.
  - Require a per-session 32-byte random hex token via `?token=` query parameter or `x-preview-token` header on all endpoints (`401` otherwise).
  - Enforce CSP blocking all external origins; no wildcard CORS headers.
  - Serve frame state via `/api/frame?f=<n>` computed by `evaluateLockedFrame` directly.
  - Provide keyboard-accessible controls (Space play/pause, Left/Right step frame, Shift+Left/Right ±30 frames), scrubber, caption toggle, and live diagnostics panel.
- **Expected outcome:** Accurate offline preview matching export evaluation frame-for-frame.
- **Exceptions:** Requests outside allowlisted routes or locked assets return `404`; invalid frame index returns `400`.
- **Related requirements:** Issue 026, FR-08
- **Related tests:** Manual E2E verification (`video preview`) & `packages/renderer/src/stage/locked-evaluator.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M4-007: Complete CLI Contract & Stable Exit Codes

- **Description:** The CLI exposes the full production workflow (`init`, `assets`, `validate`, `prepare`, `lock`, `preview`, `render`, `resume`, `cancel`) with deterministic `--json` output and stable exit codes.
- **Business rationale:** Enables reliable scripting by creators, CI, and coding agents without parsing human prose.
- **Source:** `docs/ARCHITECTURE.md` §5, `docs/PRD.md` FR-11, `docs/ROADMAP.md` Issue 027
- **Preconditions:** Invoked via `video <command>` or `tsx apps/cli/src/index.ts <command>`.
- **Rule:**
  - Exit codes: `0` success, `2` validation, `3` missing dependency/permission, `4` provider failure, `5` render failure, `6` verification failure, `130` canceled.
  - `--json` emits machine-readable JSON on `stdout`; diagnostics/logs go to `stderr`.
  - Never print API keys or secret values in stdout, stderr, or receipts.
  - `render`, `resume`, and `preview` never perform network TTS calls.
- **Expected outcome:** Clean, predictable CLI surface across all milestones.
- **Exceptions:** Unknown commands print usage to stderr and exit with `2`.
- **Related requirements:** Issue 027, FR-01, FR-11, NFR-09
- **Related tests:** CLI smoke verification
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved
