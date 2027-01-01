# ADR-005: Raw Frame Streaming, Parallel Render Workers & Advanced Rig (Issue 032)

- **Status:** Accepted for parallel workers and PNG streaming, 2027-01-01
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

The approved acceleration plan reopens options B and C. Adopt parallel workers with native Metal on macOS WebGL and overlap encoding with rendering. Keep the PNG checkpoint contract for recovery. Feed ordered PNGs to FFmpeg over stdin on new jobs. Raw RGBA and segmented MP4 remain deferred because both change storage or recovery behavior. Advanced rig work remains outside this decision.

On Apple M3 the original 60-second export took 120.16 seconds in one run. With Metal and four workers the initial two-stage export took 25.19 seconds. Streaming smaller batches reduced the median to 19.08 seconds across three runs. Some trials overlapped other work. These are development measurements, not a verified 10× result. The 60-second MP4 comparison gave SSIM 0.999893. Metal can change individual pixels, so its adapter participates in job identity.

Use [the render controls](../../README.md#render-performance) for tuning and rollback. Worker count trades CPU and GPU utilization against the cost of additional browser processes. The bounded batch and stream limits do not include memory for the current checkpoint chunk. See [M4 rules](../business/m4-rules.md) for recovery and output invariants.

## Long-form verification

On the 27,000-frame fixture the previous 30-second FFprobe timeout expired after encoding. Retain full decoding with `-count_frames`, use four decoder threads and allow 10 ms per expected frame with a 30-second floor and a 30-minute ceiling. Rechecking the original MP4 took 22.29 seconds and confirmed 27,000 video frames and 900 seconds each of video and audio. This is a verification measurement only. It excludes rendering and encoding.
