# Release Checklist — Gate G5 (Milestone M5)

Version: `1.0.0-m5` | Date: `2026-12-30` | Status: Pending Owner Approval

## 1. Automated Quality Gates

- [x] `node scripts/check-deps.mjs` passes (exact pins, zero prohibited deps)
- [x] `node scripts/audit-release.mjs` passes (SBOM & `THIRD_PARTY_NOTICES.txt` coverage, pack dist SHA-256 verification)
- [x] `pnpm lint` passes
- [x] `pnpm typecheck` / `pnpm build` passes
- [x] `pnpm test` (unit + security tests incl. `notices.test.ts` & `server.test.ts`) passes
- [x] `pnpm test:integration` passes
- [x] `packs/starter` builds deterministically with 46 assets (6 backgrounds, 2 presenters, 12 motions, 6 cameras, 20 props)
- [x] `node scripts/benchmark.mjs --json-out out/m5-bench/report.json` passes NFR-07 (`17.51 ms` cold, `2.74 ms` warm median vs `≤ 2,000 ms` target)

## 2. Documentation & Provenance

- [x] Root [`README.md`](../README.md) added (purpose, setup, usage, testing, contributing)
- [x] [`docs/business/m5-rules.md`](business/m5-rules.md) documented (`BR-M5-001`–`BR-M5-005`)
- [x] [`docs/CREATOR_PLAYBOOK.md`](CREATOR_PLAYBOOK.md) added with verified catalog query examples
- [x] [`docs/benchmarks/m5-mac-report.md`](benchmarks/m5-mac-report.md) records measured host metrics & `NOT RUN` items explicitly
- [x] [`docs/adr/005-streaming-and-parallel-workers.md`](adr/005-streaming-and-parallel-workers.md) documents P2 optimization analysis
- [x] Export pipeline writes redacted `NOTICES.txt` alongside `receipt.json`

## 3. Open Items Requiring Owner Approval Before Production Release

- [ ] **Starter pack rights & art review:** Replace `LicenseRef-OwnerDraftReview` and `"pending owner review"` in `packs/starter/pack.json` + `packs/starter/rights/approval.txt`, then confirm `node scripts/audit-release.mjs --strict` exits `0`.
- [ ] **Repository license confirmation:** Confirm keeping `Apache-2.0` vs switching to `MIT` (noted in `docs/ARCHITECTURE.md` §11).
- [ ] **Full browser render benchmark runs:** Execute `10s`, `60s`, and optional `15min` (`27,000`-frame) Chromium exports on the reference Apple Silicon host and update `docs/benchmarks/m5-mac-report.md`.
- [ ] **Live Azure Speech test (optional G3 check):** Run opt-in live test only with approved budget and credentials.

## Owner Sign-Off

| Role | Name | Decision | Date | Notes |
|---|---|---|---|---|
| Product / Repo Owner | `OWNER_TO_FILL` | Pending | `YYYY-MM-DD` | |
| Art / Rights Reviewer | `OWNER_TO_FILL` | Pending | `YYYY-MM-DD` | |
