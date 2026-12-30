# Architecture | PixiJS AI Video Engine
Version 1.0.0-draft | 2026-12-30

## 1. Decisions
- ADR-001: TypeScript strict, Node arm64, pnpm workspace, PixiJS v8. Pin exact tested releases and lockfile at implementation; no floating ranges on the render environment.
- ADR-002: Separate pure timeline evaluation from GPU drawing. Scene state is a function of frame, compiled lock and seed. Do not use wall-clock ticks for export.
- ADR-003: WebGPU is preferred for exploration and opt-in/qualified release profiles; use WebGL2 stable baseline until both pass local benchmark. Pixi's guide currently describes WebGPU as experimental and recommends WebGL for production [S1]. Never claim GPU acceleration unless adapter/probe confirms; software fallback allowed only explicitly for CI or preview.
- ADR-004: Custom minimal FK rig with sprites; do not include Spine runtime by default. Optional adapter only after license/compatibility approval [S4–S5].
- ADR-005: Browser process is the GPU host, Playwright orchestrates it; Node handles assets, jobs, Azure and FFmpeg. WebGPU rendering and VideoToolbox encoding are separate stages; do not assume zero-copy GPU transfer.
- ADR-006: Frame-sequence chunk export first (lossless PNG checkpoint), then encoding; optimize raw streaming only after profiling. No Remotion dependency.
- ADR-007: JSON Schema validates structure; semantic compiler checks asset and cross-field rules. Agent only emits data.
- ADR-008: Speech is prepared into immutable cache before lock; final render is offline and never calls TTS.
- ADR-009: Local single-user architecture; modular monolith and bounded workers before any service split. SQLite/remote queues not needed for MVP; journal per job with atomic rename and exclusive lock.

## 2. System context
```mermaid
flowchart TD
  A[Creator or agent] --> C[CLI and local preview]
  C --> V[Schema and semantic compiler]
  P[Approved asset pack] --> B[Asset builder and registry]
  B --> V
  V --> T[Speech preparation]
  T --> Z[Azure Speech or mock]
  T --> L[Immutable project lock]
  V --> L
  L --> J[Job coordinator]
  J --> R[Browser worker with PixiJS]
  R --> I[PNG chunks]
  L --> M[PCM mixer and subtitles]
  I --> F[FFmpeg]
  M --> F
  F --> Q[ffprobe and export commit]
```
The browser has only read-only local asset URLs and an explicit frame request API. No secrets, filesystem control, remote network, arbitrary scripts or paid API access. Node owns authorization, hashes and process control.

## 3. Repository layout
```
apps/cli/                # init, doctor, validate, prepare, render
apps/preview/            # local browser canvas and inspector
packages/contracts/      # JSON schemas, generated TS types, error codes
packages/compiler/       # source project -> expanded/locked timeline
packages/catalog/        # pack manifests, query, graph, integrity
packages/asset-builder/  # AssetPack adapters, atlas, thumbs
packages/timeline/       # pure frame sampler, easing, blend
packages/rig/            # FK matrices, attachment resolver, clip mapping
packages/templates/      # declarative scene expansions
packages/renderer/       # Pixi backend, texture cache, scene draw
packages/speech/         # provider abstraction, Azure, mock, cache
packages/audio/          # WAV decode/mix, timing and SRT
packages/export/         # browser bridge, journal, FFmpeg, verify
packages/testing/        # fixtures, golden images, benchmark utilities
assets/source/           # own art, provenance (large files separate)
assets/dist/             # content-addressed outputs (ignored/pack release)
projects/examples/
docs/
```
Dependency direction: contracts → no dependencies; timeline and rig depend on contracts; renderer depends on timeline/rig/catalog read models; compiler depends on catalog/contracts/templates, not Pixi; audio/speech independent of renderer; CLI/export orchestrate. Avoid cyclic imports. Browser-safe packages must not import Node modules. Keep template input validation pure.

## 4. Interfaces (proposed)
```ts
type Frame = number; // validated nonnegative integer
interface RenderProfile {
  width: number; height: number; fps: 24 | 30 | 60;
  requestedBackend: 'webgpu' | 'webgl';
}
interface SpeechProvider {
  synthesize(request: SpeechRequest, signal: AbortSignal): Promise<FrozenSpeech>;
}
interface FrozenSpeech {
  pcmHash: string; sampleRate: 48000; channels: 1;
  sampleCount: number;
  words: { offsetTicks: number; durationTicks: number; text: string }[];
  visemes: { offsetTicks: number; id: number }[];
}
interface CompiledProject {
  version: 1; lockHash: string; totalFrames: number; seed: number;
  // fully expanded scenes, immutable asset/timing map, normalized audio clips
}
interface Evaluator {
  sample(project: CompiledProject, frame: Frame): FrameState;
}
interface RenderWorker {
  open(lock: CompiledProject, profile: RenderProfile): Promise<BackendReceipt>;
  capture(frame: Frame): Promise<Uint8Array>; // PNG
  close(): Promise<void>;
}
```
Types abbreviated; implement schema-derived source types and explicit internal types. The capture promise resolves only after frame draw/readback. No ticker-driven state, hidden event accumulation or capture before texture/font readiness.

## 5. Compile and render lifecycle
validate structural → validate semantics/catalog rights → expand templates → normalize tracks → compute required speech plan → prepare/cache speech → re-check speech fit → compute frame/sample schedules → freeze fonts/assets/versions → canonical hash lock. Canonical JSON: recursively sort object keys, preserve array order, UTF-8; reject NaN, infinities, unsafe integers and unpaired surrogates; use SHA-256. Include compiler/template versions and normalized input hashes. Backend receipt is distinct from content lock; job key includes lock hash, profile, actual backend, engine/browser build and encoder options.

Job states QUEUED, PREPARING, RENDERING, MIXING, ENCODING, VERIFYING, COMPLETE; CANCELED/FAILED terminal for an attempt. Resume is a new attempt on same immutable job key. Write each chunk to staging, fsync/rename when practical, manifest with start/end frames and file hashes. Revalidate hashes on resume and remove partial chunks. One exclusive process lock; detect stale lock with PID/start identity, never steal live ownership. Progress measured completed frames / total frames, not estimated wall time. Cancel via AbortSignal, terminate subprocess tree and preserve committed chunks. Outputs staged until verified then rename directory. Unlimited retries prohibited; transient IO retries ≤2 with jitter outside render semantics; deterministic errors fail immediately.

CLI contract:
```sh
video doctor --json
video init ./demo
video assets build ./packs/seed
video assets list --kind character --tag presenter --json
video validate ./demo/project.json --json
video prepare ./demo/project.json --provider mock --max-characters 2000
video lock ./demo/project.json --out ./demo/project.lock.json
video preview ./demo/project.lock.json
video render ./demo/project.lock.json --backend webgpu --out ./demo/out
video resume <job-id>
video cancel <job-id>
```
Commands are design, not yet implemented. Standard stdout JSON on --json; stderr logs; exit 0 success, 2 validation, 3 missing dependency/permission, 4 external provider failure, 5 rendering, 6 export verification, 130 canceled. Stable error payload `{code,message,path?,sceneId?,frame?,hint?}`.

## 6. Rendering
Use an explicit Pixi renderer initialization with tested preference options; inspect the actual backend and adapter, and reject unintended fallback. Canvas size equals output pixels with resolution 1; disable auto-resize and ticker; use stage containers for background, world, camera transform, foreground, screen overlay. Stable ordering by layer/z/order. Unit coordinates reference output dimensions. Preview scales the canvas CSS only; lower resolutions require a separate profile to preserve aspect and camera mapping. Preload decoded textures and exact font files; await document.fonts.ready plus per-family checks. Disable font fallback for required glyphs or report validation failure. Use consistent texture filtering, premultiplication, clear color and SDR conversion. No dynamic network assets or OS-dependent random/emoji fonts in locked exports.
Frame: evaluate pure state → reconcile display objects → render to canvas or RenderTexture → await capture → encode PNG → verify dimensions. Prototype renderer.extract and canvas extraction against pinned Pixi/browser; avoid assuming screenshot always includes WebGPU canvas. Test premultiplied alpha and color test card. Probe context/device loss; discard failed chunk, restart same backend or create distinct fallback job. GPU resource lifecycle: preload active scenes + next scene, ref counts, destroy evicted textures, retain atlas ownership, dispose on close. Use at most 2 pending frames per worker, one worker default. Measure memory before adding parallelism.

## 7. Audio and timing
Audio is master for speech content, project frame grid is master for video. Azure returns offsets in 100ns ticks; preserve integers and convert using rational math. Configure output WAV PCM and normalize to 48 kHz mono in prepare; retain frozen provider bytes/hash and normalized PCM. For clip frame f at fps F: starting sample floor(f*48000/F); event sample offset round(ticks*48000/10000000); event frame = f + ceil(ticks*F/10000000) (first sampled frame at or after event). Use integer/BigInt intermediates to avoid drift. Duration fit uses sample-domain end against clip/scene endpoint. Mixer accumulates float32 then applies fixed gain/limiter policy, no random normalization; silence pad to exact total sample floor(totalFrames*48000/F). SRT events from word groups, absolute integer ms, clamped to clip, no overlaps or zero intervals. See ANIMATION for mouth logic.
Speech provider receives exact canonical SSML built from escaped text; allowlist voices/style, reject arbitrary SSML, external audio, DTD/entity injection. API key/region via env or secret store only in Node. Per request timeout, cancellation, character budget, no paid retries without bounded policy. Cache key includes provider/region/voice/locale/SSML/format/normalizer version; immutable WAV, events and receipt; validate duration and metadata before committing. Live synthesis may vary; reproducible render applies to frozen speech, not re-synthesis. If chosen voice lacks viseme events, explicit fail for required lip sync, otherwise use documented generic mouth/closed mode and report degraded quality.

## 8. Export
Use `spawn` argv arrays, never shell concatenation. Require numbered continuous PNG names (zero-based 8 digits), construct input only under verified staging root. Example command (probe available encoders and options first):
```sh
ffmpeg -nostdin -hide_banner -framerate 30 -start_number 0 -i frames/%08d.png \
  -i mix.wav -map 0:v:0 -map 1:a:0 -c:v h264_videotoolbox -b:v 12M \
  -pix_fmt yuv420p -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart output.tmp.mp4
```
Color tags alone do not convert RGB to correct YUV: establish and test actual conversion/range with color chart; implementation must set verified conversion filter and tags. Example not a tested production command. Reject odd dimensions. Do not use -shortest to hide timing errors; mixer yields exact PCM length. FFprobe count video frames, verify dimensions/fps/codec/audio sample rate and stream timing with AAC priming tolerance, and decode first/last frame. If requested hardware unavailable, explicit software policy (portable available encoder or separately approved libx264 build). Record actual FFmpeg build configuration/license; not all builds have same license. PNG disk estimate: frames × sampled median PNG size; check free space + safety margin (20%) before render, report job-specific estimate. Retain intermediates until successful commit; configurable cleanup. Stream raw RGBA later if profiling supports it; chunk recovery must remain.

## 9. Security and operational limits
Treat projects and packs as untrusted. JSON max 10 MiB; ≤200 scenes; ≤10,000 instantiated nodes; ≤30 min at 60 fps; max 4096 dimension; pack import max 2 GiB and 4096×4096 MVP textures; guard decompression bombs, reject symlinks, path traversal, executable files, external references and SVG active content. Decode in bounded workers, sanitize or rasterize vetted SVG only. Enforce path containment via realpath and no writes outside job/workspace. Local preview binds loopback, random token, no wildcard CORS or arbitrary file serving. Browser intercepts requests and rejects all except exact localhost asset origin. Secrets redacted, no render telemetry by default. Require disk budget, timeout for worker commands, graceful exit, log rotation. Generate SBOM and audit dependencies; no auto-update inside job.

## 10. Testing and benchmarking
Unit: schema errors, rational clock at 24/30/60, transforms, ordering, blend, seeded particles, audio offsets, cache keys, path handling and license deny. Integration: mock TTS, fixture asset build/lock, corruption, cancellation/resume, FFprobe. Visual: frame indices 0, midpoint, boundary-1, boundary and last for each scene, stable environment recorded; compare raw pixels same backend, cross backend use proposed SSIM ≥0.99 for approved sample with manual inspection, not universal guarantee. Export MP4 bit-identical is not promised, especially hardware encoder; compare decoded frames before encode and perceptual decoded output after.
Benchmark cold/warm 3 runs minimum: 10s/1080p30 rig and particles; 60s/1080p30 mixed scenes; 15 min stress; optionally 4K exploratory. Record CPU/GPU identity, backend, runtime versions, temperature/power if available, FPS, p50/p95 eval/draw/capture/encode, total wall time, peak RSS across Node/browser/FFmpeg, peak disk, bytes/frame, dropped frames. Compare against same lock and backend. No real benchmark yet. CI uses mock speech and software-capable Chromium smoke; Mac arm64 hardware runs manual or self-hosted, never pass a software run as GPU validation.

## 11. Research and licensing register
Reviewed 2026-12-30. Check exact release tarballs, transitive packages and notices at implementation. These links are upstream references, not legal advice.
| Ref | Component and evidence | Decision |
|---|---|---|
| S1 | [Pixi renderer guide](https://pixijs.com/guides/components/renderers/) | WebGPU path plus stable WebGL baseline |
| S2 | [PixiJS MIT](https://github.com/pixijs/pixijs/blob/dev/LICENSE) | Adopt v8 |
| S3 | [AssetPack MIT](https://github.com/pixijs/assetpack/blob/main/LICENSE) | Adopt for pre-processing/atlases; wrap adapter |
| S4 | [Spine Pixi runtime](https://en.esotericsoftware.com/spine-pixi) | Optional compatible runtime, not core |
| S5 | [Spine runtime license](https://en.esotericsoftware.com/spine-runtimes-license) | Restricted conditions including editor license and redistribution; not MIT; review before integration |
| S6 | [Tween.js MIT](https://github.com/tweenjs/tween.js/blob/main/LICENSE) | Optional easing reference; pure custom sampler initially |
| S7 | [Ajv MIT](https://github.com/ajv-validator/ajv/blob/master/LICENSE) | JSON Schema 2020-12 validator |
| S8 | [Playwright Apache-2.0 package](https://github.com/microsoft/playwright/blob/main/package.json) | Browser host and tests |
| S9 | [Speech SDK MIT metadata](https://github.com/microsoft/cognitive-services-speech-sdk-js/blob/master/package.json) | SDK only; Azure service commercial terms and usage charges separate |
| S10 | [Azure viseme](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-speech-synthesis-viseme) / [word metadata](https://learn.microsoft.com/en-us/javascript/api/microsoft-cognitiveservices-speech-sdk/speechsynthesiswordboundaryeventargs?view=azure-node-latest) | Verify chosen voice support and timing |
| S11 | [FFmpeg licensing](https://ffmpeg.org/legal.html) | LGPL default, optional GPL/nonfree build changes obligations; use external binary and audit distribution, patent considerations separate |
| S12 | [VideoToolbox encoder source](https://www.ffmpeg.org/doxygen/trunk/videotoolboxenc_8c.html) | Probe h264_videotoolbox on macOS |
Candidate DragonBones forks: evaluate maintenance, exact license and Pixi v8 compatibility only later; avoid adopting an unverified adapter. No third-party asset is implicitly licensed through its renderer. Keep code and content licenses separate. Proposed engine MIT; pack licenses individually selectable; no release license finalized until owner approval.
