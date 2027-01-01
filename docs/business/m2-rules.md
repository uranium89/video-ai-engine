# M2 Business Rules

Version: `1.0.0-m2` | Date: `2026-12-30` | Status: Approved (with documented M2 draft items)

This document captures the business rules enforced by Milestone M2 (Issues `014–019`) per `AGENTS.md`. Each rule has a stable `BR-M2-*` identifier traceable to implementation and automated tests.

## Documented M2 Assumptions & Draft Items

- **Issue 030, approved props (BR-M2-004, BR-M2-007).** The owner approved [all 20 designs](../concepts/starter-props/README.md). Each original prop ID gains an individual transparent PNG at `2.0.0` with the same placement bounds, anchor and search tags. A catalog containing only 1.0.0 must leave 2.0.0 unresolved. Loading both versions must preserve every original reference.

- **Issue 030, approved backgrounds (BR-M2-004, BR-M2-007).** The owner selected [six illustrations](../concepts/starter-backgrounds/README.md), including the night city and taller chalkboard. Only an explicit background reference at `2.0.0` selects the new art. A scene with `starter.office@1.0.0` retains its original pixels even with 2.0.0 presenters. Missing versions must fail validation, and changed built images must fail lock verification. Existing projects and locks require no migration.

- **Issue 016, approved presenter redesign (BR-M2-001–005, BR-M2-007).** The owner approved the two [concepts](../concepts/starter-presenters/README.md) for an optional starter 2.0.0 pack. Exact 1.0.0 references must retain their original art and frame output. Redesigns must show the existing motions, four expressions, blinks and eight mouth shapes in both preview and export. Speech overrides only the speaking character’s mouth. Given the same locked inputs, seeking to a frame must reproduce its pose. Missing parts, changed artwork or incompatible skeletons must fail verification. See [animation review](../ANIMATION.md#7-testing) and the release checklist for separate visual and rights sign-off.

- **Font:** No external OFL WOFF2 font binary was supplied for offline bundling; M2 continues using the deterministic sans-serif/monospace font stack established in M1. Font bundling remains deferred.
- **Starter Character Art (Issue 016):** `packs/starter` provides original programmatically generated editorial-flat cutout sprites (`presenter-a` and `presenter-b`, 4 facial expressions, blink, 8 mouth states) under `rightsId: "original-m2-starter-draft"` pending final owner art-style sign-off.
- **Atlas Packing (Issue 015):** Wrapped behind the `AssetPacker` adapter interface in `packages/asset-builder` so the packing backend can be swapped without changing callers. Settings: max 4096×4096 px, 2 px padding + 1 px edge extrusion, no rotation, no trim, sorted input order.

---

### BR-M2-001: Custom FK Skeletal Rig & Compatibility

- **Description:** Cutout 2D procedural FK rig evaluates local transforms as `T * R * S` and world transforms as `World_i = World_parent * Local_i` in topological parent order.
- **Business rationale:** Guarantees deterministic, testable character rigging without Spine licensing restrictions (ADR-004).
- **Source:** `docs/ANIMATION.md` §2
- **Preconditions:** Skeleton JSON defines a single root bone (`parent: null`), unique bone/slot IDs, acyclic parent graph, finite rest transforms, and valid slot bone references.
- **Rule:**
  - Rest coordinates are pixels (`x` right, `y` down); rotations are degrees clockwise converted once to radians.
  - Slot draw order is sorted by explicit `(z, id)`, independent of bone traversal order.
  - Rig compatibility requires exact `skeletonId@version` match; no implicit retargeting.
  - No negative scale mirroring implicitly applied at bone level.
- **Expected outcome:** Identical finite 2D affine matrices and ordered slots for any valid pose.
- **Exceptions:** Cycles, multiple roots, missing parent bones, missing slot bones, or non-finite rest transforms throw `RigValidationError`.
- **Related requirements:** Issue 014
- **Related tests:** `packages/rig/src/rig.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-002: Motion Clip Evaluation & Layer Precedence

- **Description:** Motion clips resample deterministically from authored `clip.fps` to project `fps` using pure keyframe evaluation and fixed layer precedence.
- **Business rationale:** Ensures frame-seek invariance and avoids double transforms or stateful pose drift.
- **Source:** `docs/ANIMATION.md` §1, §3
- **Preconditions:** Clip keyframes are strictly sorted unique frames with frame `0` at start and `durationFrames - 1` at end (1-frame clips have a single key at `0`). No duplicate `(bone, property)` channels in the same layer.
- **Rule:**
  - Layer order: `bind pose → base skeletal clip → additive gesture → expression slots → lip-sync mouth slot → camera/world transform → screen overlay`.
  - Loop modes: `once` (stretch-fit full motion across requested duration, hold terminal pose), `repeat` (authored time rate 1.0, phase 0 at clip start, `local mod duration`), `pingpong` (period `2 * (duration - 1)`, 1-frame safe).
  - Rotation uses shortest signed angle interpolation; easing is restricted to the 6-function allowlist (`linear`, `step`, `easeInQuad`, `easeOutQuad`, `easeInOutCubic`, `easeOutBack`).
  - Pose blending samples both poses purely at `frame`; discrete attachment switches occur at `weight >= 0.5`.
- **Expected outcome:** Identical sampled pose regardless of forward, reverse, or random seek order.
- **Exceptions:** Invalid keyframe order, missing terminal keyframe, or duplicate channels fail validation.
- **Related requirements:** Issues 014, 017
- **Related tests:** `packages/rig/src/rig.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-003: Facial Animation, Blinks & 22-Viseme Mouth Schedule

- **Description:** Mouth states map exhaustively from all 22 Azure viseme IDs (`0..21`) plus `closed` fallback, scheduled purely from integer 100 ns tick offsets.
- **Business rationale:** Produces reproducible lip-sync schedules synchronized to exact integer frames without accumulating state.
- **Source:** `docs/ANIMATION.md` §4
- **Preconditions:** Viseme events carry integer `offsetTicks >= 0` and `id ∈ [0..21]`.
- **Rule:**
  - Event frame = `sceneStart + speechStart + ceil(ticks * fps / 10_000_000)` using `BigInt` rational arithmetic.
  - Multiple events mapping to the same frame resolve deterministically: latest `offsetTicks` wins, stable input sequence tie-break.
  - Mouth holds `rest` before the first event and returns to `rest` at actual audio end frame.
  - Blinks are stateless deterministic intervals keyed by `(seed, actorId, localFrame, fps)`.
- **Expected outcome:** Total exhaustive coverage for visemes `0..21`; zero state accumulation across seeks.
- **Exceptions:** Out-of-range viseme IDs (`< 0` or `> 21`) throw `RangeError`.
- **Related requirements:** Issues 014, 016
- **Related tests:** `packages/rig/src/rig.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-004: Quarantined Asset Build & Deterministic Atlas Packing

- **Description:** Asset packs build deterministically into content-addressed `dist/` outputs with strict path, MIME, PNG dimension, and SHA-256 verification.
- **Business rationale:** Prevents untrusted packs from escaping workspace boundaries, introducing corruption/bombs, or producing non-reproducible manifests.
- **Source:** `docs/ASSETS.md` §2–3
- **Preconditions:** Pack root contains valid `pack.json` and referenced source files.
- **Rule:**
  - Reject symlinks, absolute paths, `..` traversal, or `realpath` escaping pack root (`INTEGRITY_FAILED`).
  - Permit only `.png`, `.json`, `.txt`, `.woff2` extensions in pack assets.
  - Reject PNGs exceeding `4096×4096` px or decompression pixel budget; reject total pack size > `2 GiB`.
  - Atlas packing uses sorted input order, max `4096×4096`, `2 px` padding, `1 px` edge extrusion, no rotation, no trim.
  - Emit content-addressed `dist/assets/<sha256>.<ext>`, `dist/atlases/`, `dist/thumbnails/`, `dist/catalog.json`, and `dist/THIRD_PARTY_NOTICES.txt`.
  - Publish atomically via staging directory + rename.
- **Expected outcome:** Repeat builds of identical source produce identical SHA-256 hashes and manifests.
- **Exceptions:** Invalid rights, missing files, corrupted PNG headers, or limit violations abort before modifying `dist/`.
- **Related requirements:** Issue 015
- **Related tests:** `packages/asset-builder/src/builder.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-005: Deterministic Motion, Camera, Transition & Particle Presets

- **Description:** Engine exposes 12 motion presets, 6 camera presets, 6 transition presets, and stateless keyed particle emitters.
- **Business rationale:** Gives creators/agents a safe, declarative vocabulary without exposing Pixi internals or unseeded randomness.
- **Source:** `docs/ANIMATION.md` §5–6, `docs/ASSETS.md` §5
- **Rule:**
  - **12 motions:** `idle`, `talk`, `listen`, `point-left`, `point-right`, `nod`, `shake-head`, `wave`, `think`, `surprised`, `walk-in-place`, `sit` (all targeting `starter.humanoid@1.0.0`).
  - **6 cameras:** `static`, `slow-push`, `pull-back`, `pan-left`, `pan-right`, `follow-target` (zoom clamped to `[0.25, 4]`).
  - **6 transitions:** `cut`, `fade`, `crossfade`, `slide-left`, `slide-right`, `wipe` (1-frame non-cut transitions behave as cut).
  - **Particles:** Analytic position/opacity as a pure function of age and `seededUnitFloat(seed, sceneIdx, emitterIdx, particleIdx)`.
- **Expected outcome:** Cold-state evaluation matches sequential playback bit-for-bit.
- **Related requirements:** Issue 017
- **Related tests:** `packages/rig/src/presets.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-006: Six Template Expanders & Safe-Area Layout

- **Description:** All six scene templates (`presenter`, `dialogue`, `title`, `comparison`, `chart`, `diagram`) expand purely into ordered declarative primitives within 16:9 5% safe margins.
- **Business rationale:** Separates declarative authoring from rendering and prevents clipped, overlapping, or fabricated visual content.
- **Source:** `docs/DSL.md` §2
- **Preconditions:** Scene content matches its tagged union `kind === scene.template` and profile is 16:9 even dimensions.
- **Rule:**
  - Safe margins: `5%` of profile width/height on all sides.
  - Text layout shrinks down to a documented minimum readability threshold before rejecting with `TEMPLATE_OVERFLOW`.
  - `comparison` requires 2 items with identical `unit`.
  - `chart` uses zero baseline for bars (signed values allowed) and category-order polylines for line charts; zero fabricated points.
  - `diagram` lays out nodes deterministically in array order on a fixed grid and rejects overlapping or out-of-bounds nodes/labels (`TEMPLATE_OVERFLOW`).
  - Every emitted primitive has a deterministic stable ID and explicit `z`.
- **Expected outcome:** Reproducible primitive arrays across runs; explicit overflow errors when content exceeds safe bounds.
- **Related requirements:** Issue 018
- **Related tests:** `packages/templates/src/templates.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-007: Canonical Immutable Project Lock

- **Description:** Lock compilation freezes all expanded primitives, asset refs/hashes, skeleton refs, template/compiler versions, and prepared speech hashes under a canonical SHA-256 `lockHash`.
- **Business rationale:** Guarantees offline, reproducible renders and detects any post-lock tampering or unsupported lock version.
- **Source:** `docs/DSL.md` §5, `docs/ARCHITECTURE.md` §5
- **Preconditions:** Source project passes `BR-M1-001` and `BR-M1-004`, and all required speech clips are prepared.
- **Rule:**
  - Canonical JSON recursively sorts object keys, preserves array order, encodes UTF-8, and rejects `NaN`, `±Infinity`, unsafe integers, and unpaired UTF-16 surrogates.
  - `lockHash` is the lowercase hex SHA-256 digest of the canonicalized lock payload (excluding `lockHash` itself).
  - Returned lock validates strictly against `docs/schemas/lock.schema.json` (`version: 1`).
  - `verifyProjectLock` rejects unknown versions or any mutated field with `INTEGRITY_FAILED`.
- **Expected outcome:** Repeated compilation of identical inputs yields byte-identical JSON and identical `lockHash`.
- **Related requirements:** Issue 019
- **Related tests:** `packages/compiler/src/lock-compiler.test.ts`
- **Owner:** Engine Team
- **Effective date:** 2026-12-30
- **Status:** Approved

### BR-M2-008 — Standalone props (030)

The owner requested optional placement and animation with unchanged existing projects. The compiler checks exact prop versions, usage rights, bounds and anchors, unique instance IDs across actors and props, and increasing scene-local keys within the scene. Multiple instances may share one texture. The lock freezes geometry and includes the referenced bytes by hash. Omitted props produce no additional lock fields. Preview and export sample the [same transforms](../DSL.md#standalone-props) on every seek. Reject missing versions, duplicate frames and keys at the exclusive scene end.
