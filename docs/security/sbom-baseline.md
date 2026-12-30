# SBOM Baseline & Dependency Register

Date: 2026-12-30 | Milestone: M5 (Issue 028 refresh; baseline established in M0 Issue 002)

## Repository License Note

- Root `LICENSE` file is **Apache License 2.0**.
- `docs/ARCHITECTURE.md` §11 notes a proposed engine license of **MIT** pending owner confirmation.
- Root `package.json` currently reflects `Apache-2.0` to match the existing `LICENSE` file until the owner decides otherwise.

## Pinned Direct Dependencies (M0)

| Package | Pinned Version | License | Upstream Homepage | Purpose |
|---|---|---|---|---|
| `typescript` | `5.9.3` | Apache-2.0 | https://www.typescriptlang.org/ | Strict TypeScript compiler (pinned `<6.1.0` for `typescript-eslint` peer compatibility) |
| `vitest` | `5.1.2` | MIT | https://vitest.dev | Unit & integration test runner |
| `eslint` | `10.17.0` | MIT | https://eslint.org | Static analysis & import-boundary enforcement |
| `typescript-eslint` | `8.79.0` | MIT | https://typescript-eslint.io/packages/typescript-eslint/ | Type-checked ESLint rules |
| `@types/node` | `26.6.12` | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node | Node.js type definitions |
| `tsx` | `4.23.18` | MIT | https://tsx.hirok.io | Direct TypeScript execution for CLI & spikes |
| `ajv` | `8.21.0` | MIT | https://ajv.js.org | JSON Schema 2020-12 strict validator |
| `ajv-formats` | `3.0.1` | MIT | https://github.com/ajv-validator/ajv-formats#readme | Ajv format validators |
| `pixi.js` | `8.24.0` | MIT | http://pixijs.com/ | WebGPU / WebGL2 2D renderer |
| `playwright` | `1.66.1` | Apache-2.0 | https://playwright.dev | Browser GPU host & automated capture |

## External System Binaries (Not Bundled)

| Binary | Observed Local Version | Build / License Note |
|---|---|---|
| `node` | `v26.15.1` (arm64) | MIT |
| `pnpm` | `12.31.0` | MIT |
| `ffmpeg` / `ffprobe` | `9.1` (`/opt/homebrew/bin`) | Built with `--enable-gpl --enable-libx264 --enable-videotoolbox --enable-audiotoolbox --enable-neon`. External process invocation only; review distribution obligations before shipping any bundle. |

## Optional Live-Only Dependencies (Not Installed in Offline Baseline)

| Package | License | Upstream Homepage | Purpose |
|---|---|---|---|
| `microsoft-cognitiveservices-speech-sdk` | MIT (SDK only; Azure commercial terms separate) | https://github.com/microsoft/cognitive-services-speech-sdk-js | Loaded dynamically by `AzureSpeechProvider` when running opt-in live Azure synthesis outside offline CI. Pin an exact version in `packages/speech/package.json` when enabled. |

## Prohibited Dependencies (Enforced by `scripts/check-deps.mjs`)

- `remotion`, `@remotion/*` (out of scope per PRD/ARCHITECTURE)
- `@esotericsoftware/spine-*`, `pixi-spine` (restricted license; custom FK rig used per ADR-004)
- Floating version ranges (`^`, `~`, `*`, `latest`, `>=`) in workspace manifests
