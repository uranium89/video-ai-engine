# M3 Business Rules

Version: `1.0.0-m3` | Date: `2026-12-30` | Status: Approved

This document captures the business rules enforced by Milestone M3 (Issues `020–022`) per `AGENTS.md`. Each rule has a stable `BR-M3-*` identifier traceable to implementation and automated tests.

## Documented M3 Assumptions & Draft Items

- **Live Azure Voice Sample (Exit Gate):** Live synthesis is strictly opt-in behind `AZURE_SPEECH_LIVE_TEST=1` with `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` and an explicit character budget (`--max-characters`, default `200` for the live integration test). Offline CI and default `pnpm test` run exclusively with mock providers/transports and zero network access.
- **SDK Loading:** `AzureSpeechProvider` accepts an injectable `AzureSpeechTransport` for deterministic offline testing and loads `microsoft-cognitiveservices-speech-sdk` dynamically for live synthesis.
- **Module Boundary:** Audio mixing (`mixer.ts`) and SRT export (`captions.ts`) reside in `packages/speech` to avoid unnecessary workspace churn while keeping rendering and compiler logic decoupled from audio encoding.

---

### BR-M3-001: SSML Allowlist & Injection Defense

- **Description:** Canonical SSML sent to speech providers is constructed strictly from XML-escaped plain text with validated voice and locale identifiers.
- **Business rationale:** Prevents SSML injection, DTD/entity expansion attacks, external `<audio>` fetches, and unexpected billing or content manipulation.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ROADMAP.md` Issue 020
- **Preconditions:** `SpeechRequest` contains non-empty `text`, `voice`, and `locale`.
- **Rule:**
  - Reject disallowed XML 1.0 control characters (`\x00-\x08`, `\x0B`, `\x0C`, `\x0E-\x1F`).
  - Reject DTD/entity declarations (`<!DOCTYPE`, `<!ENTITY`), `<audio`, and `<script` tags case-insensitively in raw input text.
  - XML-escape `&`, `<`, `>`, `"`, and `'` in plain text.
  - Validate `locale` matches `^[a-z]{2,3}-[A-Z]{2}$` and `voice` matches `^[A-Za-z0-9-]+$`.
  - When a voice allowlist is supplied, reject any voice not in the allowlist (`VOICE_UNSUPPORTED`).
- **Expected outcome:** Deterministic canonical `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="...">` document containing a single `<voice name="...">` element.
- **Exceptions:** Invalid input throws `SsmlValidationError` with code `SCHEMA_INVALID` or `VOICE_UNSUPPORTED`.
- **Related requirements:** Issue 020
- **Related tests:** `packages/speech/src/ssml.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-002: Azure Provider Security, Budget & Timeout

- **Description:** The Azure Speech adapter isolates credentials in Node, enforces character budgets, timeouts, cancellation, and bounded retries, and emits redacted metadata receipts.
- **Business rationale:** Protects API credentials from leaking into logs, browser contexts, or lock files, and prevents runaway paid synthesis calls.
- **Source:** `docs/ARCHITECTURE.md` §7, §9, `docs/ROADMAP.md` Issue 020
- **Preconditions:** Credentials (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`) are supplied via explicit Node config or environment variables.
- **Rule:**
  - Secret keys are never included in errors, receipts, logs, or cache keys.
  - Character length must not exceed configured `maxCharacters` (default `5000` per request).
  - Every request honors caller `AbortSignal` and per-request timeout (`timeoutMs`, default `30000`).
  - Retries are disabled by default (`maxRetries = 0`) and capped at `<= 1` retry only for explicitly transient transport errors (e.g., HTTP 429/503).
  - Emit a redacted `SpeechSynthesisReceipt` containing provider, region, cacheKey, normalizerVersion, `ssmlHash`, `pcmHash`, `sampleCount`, `wordCount`, `visemeCount`, `cacheHit`, `degradedLipSync`, and timestamp.
- **Expected outcome:** Safe, bounded synthesis returning 48 kHz mono 16-bit PCM WAV, monotonic word/viseme metadata, and redacted receipt.
- **Exceptions:** Missing credentials, timeout, cancellation, budget violation, or SDK absence fail with explicit errors without leaking secrets.
- **Related requirements:** Issue 020
- **Related tests:** `packages/speech/src/azure-provider.test.ts`, `packages/speech/src/azure-provider.live.integration.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-003: Extended Immutable Speech Cache Key

- **Description:** Speech cache keys include provider, region, voice, locale, canonical SSML, audio format, and normalizer version, verifying WAV format and integrity before atomic commit.
- **Business rationale:** Prevents cache collisions when SSML, voice, region, format, or normalization rules change, and ensures corrupted audio never enters the immutable cache.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ROADMAP.md` Issue 020
- **Preconditions:** Audio bytes are 48 kHz mono 16-bit PCM WAV.
- **Rule:**
  - Compute SHA-256 over canonical JSON `{ format, locale, normalizerVersion, provider, region, ssml, voice }`.
  - Validate RIFF/WAVE header (48 kHz, 1 channel, 16-bit PCM), exact `sampleCount`, and `pcmHash` before atomic temp-file + rename commit.
  - Verify `pcmHash` on every cache read; fail with `INTEGRITY_FAILED` on mismatch.
  - Store `.wav`, `.json` metadata, and optional `.receipt.json` atomically.
- **Expected outcome:** Deterministic cache hits for identical requests; immediate integrity failure on tampering or malformed audio.
- **Exceptions:** Character budget exceedance, `AbortSignal`, invalid WAV format, or hash mismatch throw errors without modifying existing cache entries.
- **Related requirements:** Issues 012, 020
- **Related tests:** `packages/speech/src/azure-provider.test.ts`, `packages/speech/src/speech.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-004: Speech Fit & Empty Viseme Policy

- **Description:** Prepared speech must fit within its allocated timeline window, map all 22 Azure viseme IDs (`0..21`) within `<= 1` frame drift, and apply an explicit empty-metadata policy.
- **Business rationale:** Guarantees lip-sync accuracy and prevents silent audio truncation or missing mouth animation on voices lacking viseme support.
- **Source:** `docs/ANIMATION.md` §4, `docs/ROADMAP.md` Issue 021
- **Preconditions:** Speech clip has integer `[startFrame, startFrame + durationFrames)` and 48 kHz `FrozenSpeech`.
- **Rule:**
  - `actualSamples <= frameToSampleFloor(endFrame, fps) - frameToSampleFloor(startFrame, fps)`; overrun fails with `SPEECH_OVERRUN`.
  - Viseme event frame = `clipStartFrame + ceil(offsetTicks * fps / 10_000_000)` using `BigInt` math; schedule entry frame matches within `<= 1` frame of exact continuous time `offsetTicks / 10_000_000 * fps`.
  - If `lipSync === true` and `visemes.length === 0`, fail with `VISEME_MISSING`.
  - If `lipSync === false` and `visemes.length === 0`, emit `VISEME_MISSING` warning and mark receipt `degradedLipSync: true` (holding `rest`/`closed` mouth state).
- **Expected outcome:** Verified fit and bounded-error mouth schedules across 24/30/60 fps.
- **Exceptions:** Out-of-range viseme IDs throw `RangeError`.
- **Related requirements:** Issue 021
- **Related tests:** `packages/compiler/src/lock-compiler.test.ts`, `packages/rig/src/rig.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-005: Unicode-Safe Caption Grouping

- **Description:** Word boundary metadata is grouped into deterministic, non-overlapping caption cues safe for Unicode grapheme clusters (including Vietnamese combining marks, CJK, and emoji).
- **Business rationale:** Ensures readable, accurately timed captions that never split combining characters or produce overlapping intervals.
- **Source:** `docs/ANIMATION.md` §4, `docs/ROADMAP.md` Issue 021
- **Preconditions:** `clipEndFrame > clipStartFrame` and `fps ∈ {24, 30, 60}`.
- **Rule:**
  - Group words respecting configurable `maxWordsPerCue` (default `5`) and `maxCharsPerCue` (default `42`, measured in grapheme clusters via `Intl.Segmenter`).
  - Derive cue start/end frames via `eventFrame` and clamp within `[clipStartFrame, clipEndFrame)`.
  - Enforce strictly non-overlapping cues (`cue[i].endFrame <= cue[i+1].startFrame`) and positive duration (`endFrame > startFrame`).
  - If `speech.words` is empty, emit a single clamped fallback cue containing the original text.
- **Expected outcome:** Identical caption cue arrays for both locked scene captions and SRT export.
- **Exceptions:** Invalid frame range (`clipEndFrame <= clipStartFrame`) throws `RangeError`.
- **Related requirements:** Issue 021
- **Related tests:** `packages/speech/src/captions.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-006: Deterministic 48 kHz Audio Mixer

- **Description:** Mono 48 kHz PCM clips accumulate in float32, pass through a deterministic limiter policy, silence-pad to exact `totalSamples`, and report peak/clip/truncation statistics.
- **Business rationale:** Eliminates clipping artifacts, hidden truncation, and A/V duration drift.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ROADMAP.md` Issue 022
- **Preconditions:** `totalSamples` is a non-negative safe integer; clips contain 48 kHz mono 16-bit PCM.
- **Rule:**
  - Accumulate into `Float32Array(totalSamples)` applying per-clip `gain` (default `1.0`).
  - Track `truncatedSamples` when any clip extends past `totalSamples` (or starts `< 0`).
  - Track `clippedSamples` when mixed magnitude exceeds `1.0`.
  - Apply deterministic limiter: `'hard-clamp'` (`[-1, 1]`, default) or `'soft-tanh'` (smooth knee above threshold `0.95`).
  - Optional `failOnClip` / `failOnTruncate` abort with explicit diagnostic errors.
  - Output 48 kHz 16-bit stereo (or mono) RIFF WAV of exact length `totalSamples`.
- **Expected outcome:** Byte-exact frame-aligned WAV output with complete mixing telemetry.
- **Exceptions:** Non-finite gains or invalid `totalSamples` throw `RangeError`.
- **Related requirements:** Issue 022
- **Related tests:** `packages/speech/src/mixer.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M3-007: Standard SRT Writer

- **Description:** Caption cues convert deterministically into UTF-8 SubRip (`.srt`) format with absolute integer millisecond timestamps.
- **Business rationale:** Produces standards-compliant, Unicode-safe subtitles compatible with standard players and review workflows.
- **Source:** `docs/ARCHITECTURE.md` §7, `docs/ROADMAP.md` Issue 022
- **Preconditions:** Cues have non-negative integer frames and `fps ∈ {24, 30, 60}`.
- **Rule:**
  - Convert frame indices to integer milliseconds via `floor(frame * 1000 / fps)` using `BigInt`.
  - Format timestamps as `HH:MM:SS,mmm --> HH:MM:SS,mmm`.
  - Number cues sequentially from `1`, separated by `\n\n`, using `\n` line endings.
  - In `strict` mode (default `true`), reject zero/negative durations (`endMs <= startMs`) and overlapping cues (`prev.endMs > curr.startMs`). In non-strict mode, clamp overlaps forward and skip zero-length cues.
  - Preserve UTF-8 Unicode text verbatim.
- **Expected outcome:** Valid UTF-8 `.srt` document with exact timing and intact Unicode.
- **Exceptions:** Strict timing violations throw `RangeError`.
- **Related requirements:** Issue 022
- **Related tests:** `packages/speech/src/captions.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved
