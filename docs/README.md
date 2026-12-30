# PixiJS AI Video Engine specification
Proposed implementation baseline v1.0.0-draft, 2026-12-30.

Read PRD.md first, then ARCHITECTURE.md, ASSETS.md, ANIMATION.md and DSL.md. ROADMAP.md is the issue backlog and dependency sequence; AGENTS.md instructs coding agents. The JSON Schema and sample source fixture are supplementary machine-readable contracts, not a working engine. The example needs the proposed starter pack and prepared speech to pass semantic validation. All performance values are targets pending measurements on actual Apple Silicon. Approve art direction, engine license, paid TTS budget and target reference Mac before release. Start with M0, verify real GPU/encoder, then implement the vertical slice. No assets, audio, external services, binaries or actual runtime are bundled.

Suggested agent kickoff:
"Read all documents and AGENTS.md. Implement issue 001 only, then 002–005 in dependency order. Report exact tests and observed GPU/encoder capabilities; do not claim Apple hardware support from Linux CI. Use mock speech and minimal original approved test fixtures. Ask before changing scope, adding restricted dependencies or spending money."
