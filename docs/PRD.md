# PixiJS AI Video Engine | Product requirements
Version: 1.0.0-draft | 2026-12-30 | Status: proposed implementation baseline

## 1. Product
An asset-first, local-first, programmatic 2D video production engine. An agent writes a declarative timeline, not a new rendering program per video. A renderer transforms approved assets, reusable motions and synthesized dialogue into reproducible deliverables. Target creators include Brain Fuel (science/technology), Tiền Không Bạc (finance explainer), and original animated storytelling. A common engine hosts independently versioned art packs.

Primary workflow: script → storyboard → catalog search → valid JSON → speech preparation → reviewed preview → locked render → MP4 and subtitles. No mandatory generative image/video model, Remotion, Blender, web SaaS, or editor GUI.

## 2. Users and outcomes
| Persona | Job | Success |
|---|---|---|
| Solo creator | Produce consistent 3–15 minute explainers | Reuse most assets and motion without editing engine code |
| Animation artist | Author and preview a reusable pack | Manifest, atlas, rig, previews and rights validated before publishing |
| Coding agent | Generate and revise scenes safely | Valid JSON and actionable validation errors; no arbitrary JS |
| Technical operator | Run renders on Apple Silicon | Offline re-render of locked project with progress, resumability and provenance |

MVP quality over breadth. The first paid-use-ready vertical slice is a 60-second bilingual-capable explainer with a presenter, charts, background, captions, transitions and speech. English and Vietnamese content supported; natural pronunciation and actual viseme availability must be tested per voice. Do not promise multilingual parity.

## 3. Scope and functional requirements
| ID | Requirement | Acceptance |
|---|---|---|
| FR-01 | CLI project initialization and doctor | Sample project created; doctor reports OS, arch, browser, actual renderer, FFmpeg encoders, missing credentials without printing values |
| FR-02 | Asset build and catalog | Valid source pack becomes hash-addressed immutable assets; invalid rights, duplicates, missing dependencies fail; query kind/tags/rig compatibility |
| FR-03 | Scene DSL | JSON Schema 2020-12 plus semantic validation; rejects unknown fields, unknown IDs, unsupported effects, overlaps, invalid durations and remote paths; errors include JSON pointer |
| FR-04 | Templates | Six initial templates parameterized by declarative input, expanded before locking; deterministic layout; no template-supplied executable code |
| FR-05 | Rigged characters | Hierarchical bones/slots, attachments, FK and facial swaps; two actors can share motion through compatible skeleton IDs |
| FR-06 | Timeline | Absolute frame sampling, deterministic animation blending, camera, seeded particles, transitions; seeks and chunked render produce equivalent frames |
| FR-07 | Azure speech | Generates PCM plus word and viseme timing; caches atomically, checks missing metadata; mock provider works offline |
| FR-08 | Preview | Local browser preview supports play/pause/seek, frame index, caption toggle and scene diagnostics; same evaluator as export |
| FR-09 | Export | PNG chunks, WAV mix, MP4 H.264/AAC, SRT and render receipt; 1080p30 and 720p30 preview; FFprobe validates frame count and stream durations |
| FR-10 | Job persistence | Cancel and resume at committed chunk boundaries; input mutation invalidates stale work; failed outputs not published |
| FR-11 | Agent interface | Catalog JSON, validation JSON, plan/lock and render CLI commands with stable exit codes; agent can revise without engine source changes |
| FR-12 | Provenance | Every locked render lists engine, assets, fonts, input/voice hashes, resolved backend, browser and encoder; rights and attribution report included |

## 4. Business rules (normative)
BR-01: The source project is editable; compiled lock is immutable. Render never silently changes locked input.
BR-02: Scene duration is explicit in integer frames. Speech that overruns its allocated clip must produce an error, not silently truncate. Creator changes dialogue or scene timing and re-prepares.
BR-03a: Scenes may place and animate independent catalog props. Existing projects retain the same lock and output when props are omitted. See [BR-M2-008](business/m2-rules.md).

BR-03: Assets resolve by exact ID and version from an approved catalog. No automatic remote acquisition, unknown asset substitution, or unlicensed export.
BR-04: Preview placeholders may be used only with explicit diagnostics; final export fails if a placeholder or missing required asset remains.
BR-05: Default export contains only approved supplied/generated speech and visual content; only use authorized audio sources. No background music in the MVP fixture.
BR-06: TTS billable network calls require explicit prepare mode and a configured character budget; validate, lock, preview and render do not make paid calls.
BR-07: A render job has exactly one resolved renderer; a failed WebGPU job is retried as a new WebGL job with a new receipt, not mixed mid-run.
BR-08: No export is considered complete until all requested deliverables and checks succeed, then outputs are atomically committed.
BR-09: Catalog pack upgrades never mutate earlier assets; re-lock explicitly.
BR-10: All text, including financial claims, is creator-approved. The engine does not verify the truth of an AI script.

## 5. MVP starter content
2 original rigged presenters using one humanoid skeleton, 4 mouth/expression sets per actor family (8 mouth states each; see ANIMATION), 6 backgrounds with 2 parallax layers where useful, 20 props/icons, 12 motion presets, 6 camera presets, 6 transitions, 6 template kinds. These are planned assets, not supplied assets. Start with clean flat vector-like original art, not existing franchise characters. Phase 2 adds 10 actors, dozens of scenes and premium art packs only after throughput is proven.

Template IDs: presenter, dialogue, title, comparison, chart, diagram. Use procedural text and graphs rather than stock art for data that changes. Each must declare input constraints and visual safe areas. Charts show real values and units; never invent data.

## 6. Non-functional requirements
All figures below are proposed targets, not measured claims. Reference baseline: Apple M-series Mac, arm64 Node and Chromium, 16 GB RAM or higher; record model, RAM, OS and power state.
| ID | Target |
|---|---|
| NFR-01 | 1920×1080 30 fps final, 1280×720 preview; SDR Rec.709 convention; audio 48 kHz stereo |
| NFR-02 | 720p preview p95 frame evaluation+render ≤33.3 ms on reference device for starter scene after preload; report dropped frames |
| NFR-03 | 60s fixture median end-to-end render ≤180s excluding speech download and human review, p95 frame capture ≤100 ms; benchmark rather than guarantee |
| NFR-04 | Peak total process RSS ≤6 GiB for a 60s fixture; bounded frame queue and bounded caches; no unbounded memory growth on 15 min fixture |
| NFR-05 | Same environment and locked inputs: decoded raw frame pixels identical when repeatability supported; cross-backend comparison uses tolerances, not hash equality |
| NFR-06 | Word/viseme scheduling error ≤1 output frame relative to frozen provider timings; encoded A/V end skew ≤1 frame plus codec tolerance verified by probe |
| NFR-07 | Validate/compile 15 min synthetic 50-scene project in ≤2s after asset manifest loaded |
| NFR-08 | Offline fixture complete on CI without API keys; no external network during locked render |
| NFR-09 | Error contexts include stage, job, frame or JSON path. Logs exclude secrets, dialogue by default, and private local paths when exporting reports |
| NFR-10 | Third-party notices, SBOM and pack rights manifest required for distribution |

## 7. Out of scope
3D, physics simulation, automatic character generation, arbitrary plugins from users, full NLE, multi-tenant cloud, video model inference, paid asset marketplace, AI-written JS, custom voice cloning, mesh deformation/IK beyond later milestones, real-time collaboration, 4K60 production guarantee.

## 8. Release gates
G1 offline tiny video and CLI reproducible; G2 starter asset pack reviewed and rights pass; G3 frozen-speech and captions verified with actual chosen Azure voice; G4 60-second end-to-end fixture, visual review at 1080p and both renderers if supported; G5 15-minute stress test + recovery, license inventory and documented benchmark. No production-ready claim before all gates.

Read ARCHITECTURE.md for runtime, ASSETS.md for pack contract, ANIMATION.md for semantics, DSL.md for source contract, ROADMAP.md for tasks, AGENTS.md for implementation workflow.
