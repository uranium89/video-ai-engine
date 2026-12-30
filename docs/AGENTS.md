# AGENTS.md
Instructions for coding agents implementing PixiJS AI Video Engine.

## Mission and authoritative documents
Build the planned asset-first deterministic 2D engine. Read PRD.md (scope, BR/FR/NFR), ARCHITECTURE.md (ADRs, contracts), ASSETS.md, ANIMATION.md, DSL.md, schemas/project.schema.json, ROADMAP.md before changing related modules. Follow latest approved decision record. The specification is a proposal, not existing implementation. Do not claim a task complete without actual evidence. If docs conflict, raise the specific conflict and propose correction before coding. Keep source schema, examples, tests and docs aligned.

## Requirements and execution
- Start with issue 001 then follow dependencies and milestones. Inspect repo and environment first. Do not recreate existing code or ask questions answered by docs.
- For non-trivial changes summarize requirement, scope, assumptions, risks, interfaces, acceptance and plan; get owner confirmation if changing requirements, architecture, costs, rights or production behavior. The owner must approve proposed baseline before broad implementation.
- Deliver the smallest end-to-end working slice, not all abstractions. Each issue/PR should have bounded scope, tests, evidence, known limits and documentation. Avoid speculative services, UI or generated assets.
- Preserve user edits; don't reset, force-push, deploy, publish, buy assets or make paid API calls without approval. Do not commit credentials or copyrighted/unauthorized assets.
- Verify upstream docs and exact release license before adding dependencies. Pin versions, update lockfile, SBOM/NOTICES. Do not choose Spine as default; no Remotion/Blender. Ask before restricted license or external service.
- Use conventional commits and descriptive branch names (feat/014-fk-rig). Keep one change reviewable. Update roadmap status with actual checks. Never mark blocked work done.

## Code standards
Strict TS, no implicit any, avoid unsafe casts and non-null assertions; runtime validation for all boundaries. Prefer discriminated unions, immutable data, small pure functions, explicit typed errors. Avoid inheritance for simple composition. Separate domain rules, orchestration, and adapters. Dependency inversion only at real boundaries (speech, renderer, filesystem/process). Browser packages cannot import Node libraries. No circular dependencies, premature microservices or generalized plugin system. Keep engine behavior out of asset packs. Include explanatory comments for clock/coordinate/rights invariants rather than obvious code.

## Rendering, timing and assets
- Evaluate from locked frame and seed; never use Date.now, Math.random or accumulated delta in export. Explicit frame index, stable sorting, validated transforms. Seek and chunk rendering must agree.
- Verify real backend and report fallback; don't silently mix WebGPU/WebGL. Wait textures/fonts/GPU capture. Explicitly dispose GPU resources. No unbounded queue or cache.
- Duration in frames; Azure integer ticks -> rational sample/frame schedule. Use frozen audio for repeatability. Test overrun, zero/last frame, Unicode and missing events.
- Asset IDs exact versions; reject unknown refs, missing rights, path traversal, symlinks, corrupt hashes, unknown fields and oversized assets. No automatic external retrieval or generated filler for final render.
- Template layout: visible labels, units, safe margins, sufficient contrast/readability. No overlaps/cropped text. Preview and render share evaluator.

## Security and operational rules
Secrets only environment/secret manager in Node; redact logs; no browser key. User data untrusted; no eval, arbitrary JS/SSML, dynamic executable plugin, remote URL or unrestricted file serving. Use spawn with argv, no shell injection. Restrict loopback routes, reject external requests during render, verify path containment; limit RAM/disk/time. Billable prepare explicitly opted in with max characters; no network for offline tests. Do not use unsafe browser flags to hide GPU/security failure. Never disable verification to pass CI.
Documentation for business rules includes ID, rationale, invariant, exceptions, enforcement point and positive/negative acceptance cases. Update PRD when rules change; never hide implicit substitutions.

## Quality gates
Run relevant commands after each change (actual commands to be created in 001): pnpm lint, pnpm typecheck, pnpm test, pnpm test:integration, pnpm test:e2e. Smoke export and ffprobe for renderer changes. Use deterministic fixtures and mocks; live Azure only separately opted in. Unit test edge cases and error paths, integration tests boundaries, golden visual images with reviewed changes. Inspect real frame output and subtitles, not only exit codes. Test resource cleanup and cancellation. Performance claims require reproducible reports; reference hardware specs recorded; distinguish measured from targets. Do not just update baseline to mask regression.

## Agent handoff
Report issue IDs, modifications, decisions, exact commands and exit results, artifacts, benchmark evidence, risks, open blockers, next task. State if tests not run, actual GPU not available or external service not verified. No fake test output. If unclear or missing permission, stop at safe boundary and ask concise question; continue independent offline work if possible.
