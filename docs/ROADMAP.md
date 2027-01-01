# Implementation roadmap and backlog
Version 1.0.0-draft

Estimated effort: 6–10 weeks for a focused experienced engineer with agent assistance, subject to GPU proof and actual art production; not a commitment. Milestones sequential by gate; independent tasks may be worked separately only when dependencies and interface contracts settled. Start minimal and keep every change reviewable. Priority P0 critical, P1 next, P2 optional.

| Milestone | Outcome | Exit gate |
|---|---|---|
| M0 (2–4 days) | Environment and GPU/encoder spike | Real Mac capability receipt and 90-frame offline export |
| M1 (week 1–2) | Pure timeline, schema, registry and renderer slice | 10s source fixture compiles/renders using minimal art and mock speech |
| M2 (week 2–3) | Rig, asset builder, templates | Starter pack review, six templates, immutable lock |
| M3 (week 3–4) | Speech, captions, audio mix | Frozen live voice sample plus offline tests |
| M4 (week 4–6) | Reliable export, preview and operations | 60s fixture, resume/cancel, 1080p verified |
| M5 (week 6–10) | Stress, release quality and pack maturity | 15min test, benchmark, license notices, owner approval |

## Implementation issues
Each issue includes dependencies and definition of done. All code must include tests and documentation in same change.

| ID | Pri | Task and scope | Depends | Acceptance |
|---|---|---|---|---|
| 001 | P0 | Bootstrap pnpm/TS workspace, strict TS, scripts, CI | none | clean install, lint/type/unit, lockfile |
| 002 | P0 | Pin versions and license inventory; verify exact tarballs | 001 | SBOM baseline, upstream URLs, prohibited deps gate |
| 003 | P0 | doctor and Mac arm64 probe | 001 | real backend, encoder, device info, no secrets |
| 004 | P0 | Pixi v8 GPU spike, readback, fonts/color | 003 | 90 deterministic frames each supported backend, capture evidence; record unsupported |
| 005 | P0 | FFmpeg external invocation and probe | 003 | 90-frame fixture with silence, actual encoder and FFprobe |
| 006 | P0 | JSON Schema source validator and stable errors | 001 | schema fixture and 15+ invalid cases |
| 007 | P0 | rational frame/sample clock + pure interpolation | 001 | 24/30/60, boundary, repeat/seek cases |
| 008 | P0 | catalog registry, manifest and rights | 002,006 | unknown ref, duplicates, corruption, traversal denied |
| 009 | P0 | semantic validator with interval sweep | 006,007,008 | correct actor/scene/refs/ranges/rights, all error codes |
| 010 | P0 | renderer stage, fixed clock, image/text | 004,007 | independent frame capture, deterministic ordering, pinned font |
| 011 | P0 | minimal approved original seed art | 008 | background + presenter placeholders approved for test, runtime/source rights recorded |
| 012 | P0 | offline mock speech + frozen cache | 007 | deterministic PCM and event fixture, no network |
| 013 | P0 | 10s two-scene vertical slice | 005,009,010,011,012 | source to video, 300 frames, no hidden fallback |
| 014 | P0 | FK rig/attachment slots and motion sampler | 007,010 | unit transforms, visual pivot screenshots, random seek |
| 015 | P0 | AssetPack wrapper, atlas, thumbnail | 008,011 | deterministic manifest/hash; corruption and limits tested |
| 016 | P0 | full original starter character art | 014,015 | Both [designs](concepts/starter-presenters/README.md#animation-artwork) approved. Opt-in 2.0.0 skins integrated with preview and export. Offline WebGL checks cover 12 motions, 4 expressions, blinks and 8 mouth shapes. The [acting and lighting pass](ANIMATION.md#starter-cutout-acting-and-staging) was rendered across six backgrounds at 1080p30 (540 frames). Final motion and release rights review pending. |
| 017 | P0 | motion/camera/transition presets and particles | 014 | 12 gestures/motions, 6 camera, 6 transitions, seeded tests |
| 018 | P0 | six template expanders and dynamic charts | 009,010,016 | template input validation and golden visual tests |
| 019 | P0 | lock schema/compiler and canonical hash | 009,012,018 | freeze all refs, mutation rejected, repeat identical lock |
| 020 | P0 | Azure Speech SDK adapter and SSML allowlist | 012 | mock integration; live opt-in test using credentials, budget; metadata evidence |
| 021 | P0 | speech fit, viseme mapping and caption grouping | 014,019,020 | measured offset schedule ≤1 frame; empty metadata policy |
| 022 | P0 | mixer 48k and SRT writing | 007,021 | exact duration, no clipping/unexpected truncation, Unicode test |
| 023 | P0 | persistent job journal and atomic chunk commit | 019 | crash recovery, partial file/hash corruption and exclusive ownership |
| 024 | P0 | render worker, bounded queue/cache | 010,017,023 | continuous frames; context-loss and cancellation |
| 025 | P0 | encoding and ffprobe, verified output commit | 005,022,024 | 60s 1080p30, A/V timing, receipts, no partial final |
| 026 | P1 | preview with frame seek/play/diagnostics | 019,024 | same sampled state as export, offline network blocked |
| 027 | P1 | CLI init/list/validate/prepare/lock/render/resume | 013,019,025 | smoke via clean checkout and documented exit codes |
| 028 | P0 | security tests and license/pack notices | 015,020,025 | path/network/SSML/budget guard, SBOM and attribution |
| 029 | P0 | benchmark suite and Mac evidence | 025,026 | 3 runs each cold/warm, 10s/60s/15min, NFR report |
| 030 | P1 | asset quality expansion and creator playbook | 016,018,029 | Twenty [approved prop designs](concepts/starter-props/README.md) added as versioned transparent sprites with [scene placement and animation](DSL.md#standalone-props). Six [approved backgrounds](concepts/starter-backgrounds/README.md) integrated with catalog thumbnails and an [offline demo](../README.md#illustrated-backgrounds). Legacy lock and frame checks passed. Release rights review pending. |
| 031 | P1 | release checklist, installation and demo | 027,028,029,030 | owner accepts gates, release artifacts verified |
| 032 | P2 | raw streaming/parallel workers or advanced rig | 029 | ADR backed by benchmark; no loss of recovery |

Issue 013 may use trusted minimal internal expansion and provisional compile object; issue 019 replaces it with canonical lock after templates finalized. Do not ship early scaffold as complete. Define acceptance fixtures alongside implementations.

## Blockers and mitigations
- Actual Chromium WebGPU on Apple Silicon may be unavailable in headless mode: test headed first, record adapter, qualify WebGL baseline, avoid unsafe launch flags; no implicit CPU fallback.
- Spine licensing: excluded by design; custom cutout rig meets MVP, mesh/IK later.
- Azure credentials/voice availability: offline mock unblocks development, real test opt-in before G3, SSML/viseme support per locale.
- Art bottleneck: draw only minimal assets first; owner confirms style before 2-character pack; no unreviewed third-party assets.
- Disk/capture bottleneck: budget/checkpoint PNG; optimize after measuring.
- Cross-platform fonts/GPU reproducibility: exact assets/build and scoped metrics; require visual review.

## CI and release
PR: install frozen, lint, typecheck, unit, schema fixture, pack manifest audit, security checks, 90-frame software smoke where supported. Scheduled/manual macOS arm64 hardware job with separate GPU capability report, 60s fixture and optional live speech only with approved budget. 15min stress before release, not every PR. CI no API keys in PR, no public asset publishing. Store golden baselines by renderer/browser version; deliberate baseline changes with visual evidence. Release checklist: all P0, docs and sample command run, provenance/rights/SBOM, offline re-render, cancellation/resume, benchmarks with measured vs targets, owner approval.
