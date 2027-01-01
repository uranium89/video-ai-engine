# PixiJS AI Video Engine

Asset-first, local-first, programmatic 2D video production engine built with TypeScript, PixiJS v8, Playwright, and FFmpeg.

## Purpose

Instead of generating ad-hoc rendering code per video, creators and coding agents author a validated declarative JSON timeline referencing immutable, hash-addressed asset packs. The engine compiles an immutable `ProjectLock`, evaluates every frame purely from `(lock, frame)`, previews locally over a token-locked loopback server, and exports verified H.264/AAC MP4 + 48 kHz WAV + UTF-8 SRT + `receipt.json` + `NOTICES.txt`.

```mermaid
flowchart LR
  A[project.json] --> B[validate]
  P[packs/starter] --> B
  B --> C[prepare speech]
  C --> D[lock]
  D --> E[preview]
  D --> F[render & FFmpeg]
  F --> G[MP4 + WAV + SRT + receipt.json + NOTICES.txt]
```

Explore the [30 explainer scene templates](docs/EXPLAINER.md) and [illustrated asset gallery](packs/explainer-v1/README.md).

## Repository Structure

```text
apps/
  cli/                  # CLI entrypoint (doctor, init, assets, validate, prepare, lock, preview, render, resume, cancel, render-slice)
packages/
  asset-builder/        # Quarantined pack builder, PNG checks, deterministic atlas packer
  catalog/              # Pack manifest validation, registry, DAG resolution, integrity checks
  compiler/             # Semantic validator and canonical SHA-256 ProjectLock compiler
  contracts/            # JSON schemas, TypeScript contracts, and CLI exit/error codes
  export/               # Job journal, atomic chunks, FFmpeg/FFprobe integration, notices
  renderer/             # PixiJS v8 stage evaluator, preview server, browser render worker
  rig/                  # Custom FK skeletal rig, motion clips, facial/viseme & preset evaluators
  speech/               # Speech provider interface, offline mock, Azure adapter, cache & mixer
  templates/            # Six declarative scene template expanders (5% safe-area layout)
  timeline/             # Rational frame/sample clock, interpolation, caption timing
packs/
  starter/              # 46-asset editorial-flat starter pack (6 backgrounds, 2 presenters, 12 motions, 6 cameras, 20 props)
  explainer-v1/         # 340 illustrations and articulated characters for 30 scene recipes
  starter-v2/           # 2 articulated presenters, 6 illustrated backgrounds and 20 transparent props, used alongside starter 1.0.0
  seed-m1/              # Minimal M1 fixture pack
scripts/
  check-deps.mjs        # Dependency pinning and prohibited-dependency gate
  audit-release.mjs     # SBOM, notices, pack SHA-256, and strict rights release audit
  benchmark.mjs         # Cold/warm compile & evaluation benchmark runner
  generate-*.mjs        # Deterministic fixture and placeholder pack generators
docs/                   # Specifications, schemas, business rules, benchmarks, and checklists
```

## Prerequisites

- Node.js `>= 22`
- `pnpm` (`12.31.0` configured via `packageManager` in [`package.json`](package.json))
- `ffmpeg` and `ffprobe` (external host binaries; not bundled)
- Chromium / Google Chrome for browser-backed frame rendering (optional for unit tests)
- Optional: Azure Speech credentials via environment variables for live TTS (never required for offline mock renders or tests)

## Setup

```bash
pnpm install --frozen-lockfile
node scripts/check-deps.mjs
pnpm build
pnpm video:doctor
```

## Usage

### Quickstart

```bash
# Build the starter pack (46 assets)
pnpm exec tsx apps/cli/src/index.ts assets build packs/starter --json

# Discover approved assets from the catalog
pnpm exec tsx apps/cli/src/index.ts assets list --pack packs/starter --kind prop --json
pnpm exec tsx apps/cli/src/index.ts assets inspect starter.presenter-a@1.0.0 --pack packs/starter --json

# Validate the 60-second fixture
pnpm exec tsx apps/cli/src/index.ts validate docs/examples/fixture-60s.json --pack packs/starter --json

# Initialize a new project directory
pnpm exec tsx apps/cli/src/index.ts init ./demo
```

See [`docs/CREATOR_PLAYBOOK.md`](docs/CREATOR_PLAYBOOK.md) for the complete end-to-end authoring workflow (`init → validate → prepare → lock → preview → render → resume/cancel`) and template selection guide.

### Music and sound effects

After setup and the starter build, try the [ten-second demo](docs/examples/audio.json).
Set `"autoAudio": true` at the project root and include the audio pack alongside
your visual packs. See [soundtrack controls](docs/DSL.md#br-aud-01--optional-soundtrack).

```sh
node apps/cli/dist/index.js assets build packs/audio
node apps/cli/dist/index.js lock docs/examples/audio.json --pack packs/starter --pack packs/audio --out out/audio.lock.json
node apps/cli/dist/index.js render out/audio.lock.json --pack packs/starter --pack packs/audio --out out/audio-demo --backend webgl --encoder libx264 --cleanup-frames
node apps/cli/dist/index.js preview out/audio.lock.json --pack packs/starter --pack packs/audio
```

### Render performance

On macOS, WebGL exports request Metal and use up to four Chromium workers. Other configurations default to one worker. Fresh renders stream PNGs into FFmpeg as frames become available. Verified PNG checkpoints remain available for resume. Output resolution, FPS, encoder settings and audio format follow the same export settings.

- Set `VIDEO_RENDER_WORKERS` to `1`, `2`, `4` or `8` to tune concurrency. Reduce it if memory is limited or several exports are running.
- Set `VIDEO_RENDER_LEGACY=1` for the original single-worker browser settings, disk-based encoding and job keys. Use this setting to resume pre-acceleration macOS WebGL jobs. Metal may rasterize edges slightly differently.
- Compare `renderMetrics.totalWallMs` and `backend.adapter` in each export's `receipt.json`. Use separate fresh job and output directories for timing runs. Check `chunksReused` is zero. The RSS figure covers the CLI process only.

See [ADR-005](docs/adr/005-streaming-and-parallel-workers.md) for measurements and limitations.

### Animated presenters

Use [the eight-second dialogue](docs/examples/presenters-v2.json) to try both [redesigned hosts](docs/concepts/starter-presenters/README.md#animation-artwork). The example uses the offline mock speech provider, which produces timing and test tones. Run these commands from the repository root after setup and the starter build above.

```bash
node apps/cli/dist/index.js assets build packs/starter-v2
node apps/cli/dist/index.js assets list --pack packs/starter --pack packs/starter-v2 --kind character
node apps/cli/dist/index.js validate docs/examples/presenters-v2.json --pack packs/starter --pack packs/starter-v2
node apps/cli/dist/index.js lock docs/examples/presenters-v2.json --pack packs/starter --pack packs/starter-v2 --out out/presenter-review/dialogue.lock.json --provider mock
node apps/cli/dist/index.js render out/presenter-review/dialogue.lock.json --pack packs/starter --pack packs/starter-v2 --out out/presenter-review/export --jobs-dir out/presenter-review/jobs --chunk-frames 60 --backend webgl --encoder auto --json
```

The two 2.0.0 presenters use [DragonBones skinning](docs/ANIMATION.md#dragonbones-skinning) by default. Set `VIDEO_RIG=mesh` for the procedural mesh fallback.

For interactive playback, run `node apps/cli/dist/index.js preview out/presenter-review/dialogue.lock.json --pack packs/starter --pack packs/starter-v2`. Open the local URL it prints and press Ctrl+C to stop.

To opt in per actor, set its `asset` to `starter.presenter-a@2.0.0` or `starter.presenter-b@2.0.0` and create a new lock with both pack directories. Motion and camera presets stay at `1.0.0`. The dialogue example keeps the original office. See [pack details and rights](docs/ASSETS.md#animated-presenters).

### Illustrated backgrounds

Choose a [background](docs/concepts/starter-backgrounds/README.md) independently for each scene. For example, set `"background": "starter.city@2.0.0"` for the night skyline. Existing references and locks keep their original scenery. The [18-second silent demo](docs/examples/backgrounds-v2.json) shows all six backgrounds with their corresponding templates.

After building both packs as above, run these commands from the repository root.

```bash
node apps/cli/dist/index.js assets list --pack packs/starter --pack packs/starter-v2 --kind background
node apps/cli/dist/index.js validate docs/examples/backgrounds-v2.json --pack packs/starter --pack packs/starter-v2
node apps/cli/dist/index.js lock docs/examples/backgrounds-v2.json --pack packs/starter --pack packs/starter-v2 --out out/background-integration/project.lock.json --provider mock
node apps/cli/dist/index.js render out/background-integration/project.lock.json --pack packs/starter --pack packs/starter-v2 --backend webgl --encoder auto --chunk-frames 90 --jobs-dir out/background-integration/jobs --out out/background-integration/export --json
```

### Animated props

The [three-second example](docs/examples/props-v2.json) uses two presenters, a static laptop and a rising light bulb. Any template can use [optional props](docs/DSL.md#standalone-props). After building both packs, run the following from the repository root.

```bash
node apps/cli/dist/index.js lock docs/examples/props-v2.json --pack packs/starter --pack packs/starter-v2 --out out/placement/project.lock.json --provider mock
node apps/cli/dist/index.js render out/placement/project.lock.json --pack packs/starter --pack packs/starter-v2 --backend webgl --encoder auto --chunk-frames 30 --jobs-dir out/placement/jobs --out out/placement/export --json
```

### CLI Commands

Invoke via `pnpm exec tsx apps/cli/src/index.ts <command> [options]` (add `--json` for structured stdout output):

| Command | Purpose |
|---|---|
| `doctor` | Report host OS, CPU/RAM, Node, `pnpm`, FFmpeg/FFprobe, encoders, Chrome, and redacted credential presence |
| `init` | Scaffold a starter project JSON referencing `packs/starter` |
| `assets` | Build, list, and inspect hash-addressed asset packs |
| `validate` | Validate project JSON against schema, semantics, and pack rights |
| `prepare` | Prepare and cache speech audio (offline mock or opt-in Azure) |
| `lock` | Compile an immutable, SHA-256-locked `ProjectLock` |
| `preview` | Start the offline, token-locked local preview server |
| `render` | Render frames via browser worker, mix audio, encode MP4, and verify with FFprobe |
| `resume` | Resume an interrupted render job from verified chunks |
| `cancel` | Cancel an active render job and clean up subprocesses |
| `render-slice` | Render the M1 vertical-slice fixture |

### Using with Claude & Codex

- **OpenAI Codex CLI** reads [`AGENTS.md`](AGENTS.md) automatically.
- **Claude Code** reads [`CLAUDE.md`](CLAUDE.md), which imports `@AGENTS.md` so rules stay in one place.

**Producing a video:** Ask the agent to follow [`docs/CREATOR_PLAYBOOK.md`](docs/CREATOR_PLAYBOOK.md), [`docs/DSL.md`](docs/DSL.md), and [`docs/schemas/project.schema.json`](docs/schemas/project.schema.json) — query approved assets with `assets list --pack packs/starter --json` (never invent IDs), author `project.json`, run `validate → prepare → lock → preview/render` with mock speech by default, and report exact command results.

**Developing the engine:** Ask the agent to read [`AGENTS.md`](AGENTS.md) and the relevant `docs/business/m*-rules.md`, keep changes minimal with no unapproved dependencies, and run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `node scripts/check-deps.mjs`.

## Testing, Auditing & Benchmarks

```bash
node scripts/check-deps.mjs
node scripts/audit-release.mjs
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
node scripts/benchmark.mjs --json-out out/m5-bench/report.json
```

To measure a real browser export after building the project, run:

```bash
node scripts/benchmark.mjs --include-10s --runs 1 --json-out out/bench-test.json
```

Select `--include-60s`, `--include-15min` or `--include-render` (10 and 60 seconds). The default is three fresh runs per fixture. The report includes the median, the individual measurements and the output directory. The benchmark cleans up its intermediate PNGs after verification. For a comparison, run the same command with `VIDEO_RENDER_LEGACY=1` and a separate report path. Avoid concurrent exports during timing.

Additional probes:

- `pnpm test:e2e` — runs the PixiJS renderer spike probe (`packages/renderer/src/spike/probe.ts`).
- `node scripts/audit-release.mjs --strict` — fails if any pack rights record is still in draft review status.

## Documentation

- [`docs/PRD.md`](docs/PRD.md) — Product requirements, NFR targets, and release gates
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Runtime architecture, ADRs, and boundaries
- [`docs/ASSETS.md`](docs/ASSETS.md) — Pack manifest, atlas pipeline, and rights model
- [`docs/ANIMATION.md`](docs/ANIMATION.md) — FK rig, motion blending, visemes, and transitions
- [`docs/DSL.md`](docs/DSL.md) — Declarative scene DSL and templates
- [`docs/CREATOR_PLAYBOOK.md`](docs/CREATOR_PLAYBOOK.md) — Creator & agent workflow guide
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — Milestones M0–M5 and backlog
- [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) — Gate G5 release checklist and open sign-offs
- [`docs/benchmarks/m5-mac-report.md`](docs/benchmarks/m5-mac-report.md) — Measured Apple Silicon NFR report
- [`docs/business/`](docs/business/) — Traceable business rules (`m1-rules.md`–`m5-rules.md`)

## Current Status & Known Limitations

- `packs/starter` currently contains procedurally generated placeholder art under `LicenseRef-OwnerDraftReview` (pending owner art/rights sign-off; see [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)).
- Full browser render benchmarks (`10s`, `60s`, and `15min` Chromium exports) and optional live Azure Speech validation are listed as pending in [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md).
- Final repository license confirmation (`Apache-2.0` vs `MIT`) is pending owner sign-off.

## Contributing

Follow [`AGENTS.md`](AGENTS.md) for requirements gathering, business rule traceability, quality gates, and documentation updates. Keep changes minimal, pin exact dependency versions, and run lint, typecheck, dependency checks, and tests before merging.

## License

`Apache-2.0` (see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt)).
