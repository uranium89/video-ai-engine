# PixiJS AI Video Engine

Asset-first, local-first, programmatic 2D video production engine built with TypeScript, PixiJS v8, Playwright, and FFmpeg.

## Purpose

Instead of generating ad-hoc rendering code per video, creators and coding agents author a validated declarative JSON timeline referencing immutable, hash-addressed asset packs. The engine compiles an immutable lock (`ProjectLock`), evaluates every frame purely from `(lock, frame)`, previews locally over a token-locked loopback server, and exports verified H.264/AAC MP4 + 48 kHz stereo WAV + UTF-8 SRT + `receipt.json` + `NOTICES.txt`.

## Architecture & Docs

- [`docs/PRD.md`](docs/PRD.md) — Product requirements, business rules, NFR targets, and release gates
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Runtime architecture and boundaries
- [`docs/ASSETS.md`](docs/ASSETS.md) — Pack manifest, atlas build pipeline, and rights model
- [`docs/ANIMATION.md`](docs/ANIMATION.md) — FK rig, motion blending, visemes, and transitions
- [`docs/DSL.md`](docs/DSL.md) — Declarative scene DSL and templates
- [`docs/CREATOR_PLAYBOOK.md`](docs/CREATOR_PLAYBOOK.md) — Workflow, catalog queries, and templates
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — Milestones M0–M5 and backlog
- [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) — Gate G5 checklist and owner sign-off
- [`docs/benchmarks/m5-mac-report.md`](docs/benchmarks/m5-mac-report.md) — Measured Apple Silicon NFR report
- [`docs/business/`](docs/business/) — Traceable business rules (`m1-rules.md`–`m5-rules.md`)

## Prerequisites

- Node.js `>= 22`
- `pnpm` (`12.31.0` configured via `packageManager`)
- FFmpeg & FFprobe (external host binaries; not bundled)
- Chromium / Google Chrome for browser-backed frame rendering (optional for unit tests)

## Setup

```bash
pnpm install --frozen-lockfile
node scripts/check-deps.mjs
pnpm build
pnpm video:doctor
```

## Quickstart

```bash
# Build the starter pack (46 assets: 6 backgrounds, 2 presenters, 12 motions, 6 cameras, 20 props)
pnpm exec tsx apps/cli/src/index.ts assets build packs/starter --json

# Query props
pnpm exec tsx apps/cli/src/index.ts assets list --pack packs/starter --kind prop --json

# Validate the 60-second fixture
pnpm exec tsx apps/cli/src/index.ts validate docs/examples/fixture-60s.json --pack packs/starter --json

# Validate & benchmark the 15-minute (50-scene, 27,000-frame) fixture
node scripts/benchmark.mjs --json-out out/m5-bench/report.json
```

See [`docs/CREATOR_PLAYBOOK.md`](docs/CREATOR_PLAYBOOK.md) for the full `init → validate → prepare → lock → preview → render → resume/cancel` flow.

## Testing & Verification

```bash
node scripts/check-deps.mjs
node scripts/audit-release.mjs
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
```

## Contributing

Follow [`AGENTS.md`](AGENTS.md) for requirements gathering, business rule traceability, quality gates, and documentation updates. Keep changes minimal, pin exact dependency versions, and run lint/typecheck/tests before merging.

## License

`Apache-2.0` (see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt)).
