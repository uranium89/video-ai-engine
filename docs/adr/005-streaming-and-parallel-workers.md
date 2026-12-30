# ADR-005: Raw Frame Streaming, Parallel Render Workers & Advanced Rig (Issue 032)

- **Status:** Proposed (Deferred to Phase 2)
- **Date:** 2026-12-30
- **Related:** `docs/ROADMAP.md` Issue 032, `docs/benchmarks/m5-mac-report.md`, `BR-M4-003`, `BR-M5-005`

## Context

The verified M4 export pipeline uses a single Playwright/Pixi v8 worker that captures frames into chunked `%08d.png` files (`150` frames/chunk by default), commits each chunk atomically with SHA-256 verification, and encodes the final MP4 with FFmpeg after all chunks complete.

M5 benchmarks on Apple M3 (`darwin 25.6.0 arm64`, 16 GiB RAM) show:
- **NFR-07 compile/validate (50-scene, 27,000-frame fixture):** `17.51 ms` cold / `2.74 ms` warm median (target `≤ 2,000 ms`) — **not a bottleneck**.
- **Pure frame evaluator (`evaluateLockedFrame`):** p50 `0.002 ms`, p95 `0.005 ms`, RSS `50.5 MiB` (target `≤ 6 GiB`) — **not a bottleneck**.
- **Full browser render/PNG capture benchmarks (`10s`/`60s`/`15min`):** marked `NOT RUN` in this sandboxed pass and must be measured on the reference Mac host before optimizing.

## Alternatives Considered

### Option A — Keep Current Chunked PNG Pipeline (Chosen for MVP/M5)
- **Pros:** Deterministic atomic chunk recovery (`BR-M4-003`), simple SHA-256 verification, zero GPU contention, proven bounded RSS, zero extra complexity.
- **Cons:** Higher disk I/O for long videos (15+ min at 1080p30).

### Option B — Raw RGBA Stdin Pipe Streaming to FFmpeg
- **Pros:** Eliminates intermediate PNG write/read disk I/O and encoding overhead.
- **Cons:** Loses frame-level chunk resume unless FFmpeg encodes segment MP4s that are losslessly concatenated (`-c copy`), adding GOP/timestamp edge cases around A/V sync (`NFR-06`).

### Option C — Multi-Worker Parallel Chunk Rendering
- **Pros:** Can speed up CPU-bound compositing or multi-core hosts.
- **Cons:** Risks multiplying Chromium GPU/RSS memory footprint (`NFR-04`) and contending for a single Apple Silicon GPU queue.

### Option D — Advanced Rig (IK / Mesh Deformation)
- **Pros:** Expressive character animation beyond cutout FK.
- **Cons:** Out of scope for MVP (`docs/PRD.md` §7); increases rig schema complexity and authoring effort.

## Decision

**Defer Options B, C, and D.** Keep the verified M4 chunked PNG pipeline as the release baseline. Re-open this ADR only after collecting full `60s` and `15min` browser export profiles showing that:
1. PNG disk I/O exceeds `30%` of total wall time (justifying Option B with segment-MP4 atomic commits), or
2. Single-worker GPU utilization stays well below saturation while RSS remains `< 2 GiB` (justifying Option C).
