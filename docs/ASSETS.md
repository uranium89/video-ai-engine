# Asset library and pipeline
Version 1.0.0-draft

## 1. Asset-first approach
The engine owns rendering behavior; packs own art, metadata and compatible parameters. Build the pack once and reuse it in hundreds of scenes. Keep source art editable, distributable runtime atlases immutable, and high-quality thumbnails searchable by an agent. Never store user credentials in packs.

| Kind | Authoring source | Built form |
|---|---|---|
| background | layered PNG or vetted rasterized SVG | PNG/WebP lossless, layer manifest with parallax |
| character | modular transparent body and face sprites | PNG atlas + skeleton and attachment JSON |
| prop | transparent raster/vector original art | atlas frame + anchor and bounds |
| effect | procedural declaration or authored sprites | effect preset + optional atlas |
| motion | pose snapshots/keyframes | normalized clip JSON |
| font | licensed OTF/TTF/WOFF2 | WOFF2 plus license, glyph coverage |
| template | parameter contract and trusted engine expansion | versioned input schema and preview |
| audio | creator-authorized WAV | normalized PCM and rights record |

No stock image scraping or protected music fetching. No recognizable copyrighted characters/assets copied. Use original commissioned/created assets or explicitly authorized packs. Source files from external asset stores need per-file rights review including redistribution, modification and video output rights.

## 2. Pack layout
```
packs/starter/
  pack.json
  rights/                 # proof references and license text
  source/
    characters/presenter-a/{body,face,rig.json}
    backgrounds/office/{far.png,near.png}
    props/
    fonts/
  motions/
  templates/
  previews/
  dist/                   # build artifacts, not manually edited
    catalog.json
    assets/<sha256>.<ext>
    atlases/
    thumbnails/
    THIRD_PARTY_NOTICES.txt
```
Pack and asset IDs use lowercase reverse namespace or dot-separated segments. Reference syntax `starter.presenter-a@1.0.0`; versions strict SemVer, no ranges in source or lock. A version is immutable after publishing. Compatible assets declare explicit skeleton ID; changing bone structure requires new major skeleton version. Packs declare dependencies as exact versions. Registry resolves DAG, rejects cycles and conflicting duplicate IDs. Dist path is derived from validated content hash, not user-controlled input.

Example pack manifest (all data illustrative; files not included):
```json
{
  "schemaVersion": 1,
  "id": "starter",
  "version": "1.0.0",
  "dependencies": [],
  "assets": [
    {
      "id": "starter.presenter-a",
      "version": "1.0.0",
      "kind": "character",
      "tags": ["presenter", "human", "flat"],
      "styleFamily": "editorial-flat",
      "source": ["source/characters/presenter-a/rig.json"],
      "thumbnail": "previews/presenter-a.png",
      "skeleton": "starter.humanoid@1.0.0",
      "rightsId": "original-studio",
      "bounds": {"width": 480, "height": 900},
      "anchor": {"x": 0.5, "y": 1}
    }
  ],
  "rights": [
    {
      "id": "original-studio",
      "origin": "original",
      "creator": "OWNER_TO_FILL",
      "license": "LicenseRef-OwnerApproved",
      "proof": "rights/approval.txt",
      "commercialVideo": true,
      "redistributeSource": false,
      "redistributeRuntime": false,
      "attribution": ""
    }
  ]
}
```
A placeholder creator/proof is invalid at release. Rights booleans record reviewed permission and cannot establish rights by themselves. SPDX identifiers where known; otherwise LicenseRef with stored text and approval. Rights per asset allow overrides only with verified evidence. Derivatives inherit applicable upstream terms. Export checks commercial video, distribution checks runtime/source separately; an asset may be valid for private video but not pack resale. Generate attribution and notice report for output, including fonts. Preserve private proofs locally, don't export sensitive receipts.

## 3. Asset build steps
1. Import into quarantined workspace; validate manifest/schema/path, permitted MIME types and decoded sizes. Reject archives bombs, paths, symlinks, missing rights.
2. Normalize artwork to SDR sRGB-compatible textures, consistently premultiplied handling, transparent edges; set scale 1x at design resolution and optional 2x later. Preserve alpha. Avoid JPEG for character sprites.
3. Check required rig slots, attachment references, atlases, glyph coverage and compatible style family. Validate pivot markers in original pixel coordinates.
4. Run AssetPack in a controlled process for transforms and deterministic atlas packing. Use pinned versions; sorted input order; fixed size/padding options; output hash of actual files. Start with PNG atlas max 4096, 2px padding plus extrusion, no rotation/trim until importer tests prove pivot correction. Split by scene locality and kind, not one giant atlas.
5. Build canonical catalog containing source/build hash, exact engine/pack versions, dimensions/pivots, tags, license rights, dependency references and thumbnails. Hash catalog content; manifest files verified on read.
6. Generate previews/contact sheets using production renderer and representative idle/talk pose. Human reviews clipping, style coherence, shadows, mouth alignment, Vietnamese glyph samples, and rights.
7. Publish immutable pack locally by atomic rename; import into registry only after all checks. Re-running same pinned pipeline should produce identical outputs or a documented tool-dependent change.

### Runtime constraints
Texture budget estimated from decoded RGBA *4 bytes per pixel, not compressed disk size; mipmaps overhead recorded. Use scene-lifetime preload and reference-counted cache; avoid unloading textures actively used by other sprites. Atlas frame identifiers stable by semantic name; trim metadata explicitly honored. For parallax, each layer has z and scalar camera factor 0–1, repeat policy (clamp default), full coverage at supported zoom/pan, and a preview thumbnail. No remote image/font URL in project DSL.
Coordinate reference: original sprite dimensions, anchors normalized [0,1], bone offsets in rig units, design frame coordinates in DSL. Never apply atlas trim twice.

## 4. Catalog query contract
```sh
video assets list --kind character --tag presenter --json
video assets inspect starter.presenter-a@1.0.0 --json
```
Return exact ref, styleFamily, tags, compatible skeleton, supported expression/motions, bounds, allowed usage, and local preview reference. Stable sort by ref. Agent chooses from catalog, does not fabricate IDs. Pack authors can tag bilingual names and synonyms; semantic/vector search later, deterministic exact filters initially. Optional retrieval of top thumbnails must not require a paid image model.
If no matching asset: agent revises scene or proposes an asset work order with kind, style, dimensions, anchor, rig slots, required motions, rights and acceptance image. Missing final assets cannot be silently generated or replaced.

### Animated presenters

The [starter 2.0.0 pack](../packs/starter-v2/pack.json) contains two optional `cutout-v1` characters, six illustrated backgrounds and [20 illustrated props](concepts/starter-props/README.md). It depends on starter 1.0.0 for motion and camera presets. Supply each directory explicitly with a separate `--pack` flag for discovery, validation, locking, preview and export. See the [working example](../README.md#animated-presenters). The original version and defaults are unchanged. Keep the old lock to switch back.

For each character the first source is `skin.json`. Its locked digest covers the actor reference, exact skeleton, shoe orientation, two texture digests and all named frames. Each frame gives the zero-based page, source x/y/width/height in pixels, then left/top/width/height relative to the bone in rig units. Page 0 holds the approved design’s head, jacket, sleeve and shoe. Page 1 holds the [authored animation details](../packages/renderer/scripts/generate-presenter-details.mjs). The builder checks the ordered sources and bounds before replacing the built pack. Preview and export verify both built PNGs against the locked descriptor. Missing frames, mismatched skeletons or altered artwork fail validation. Rebuild and relock after deliberate artwork changes.

The [concepts and source prompts](concepts/starter-presenters/README.md#animation-artwork) record provenance. Both starter packs remain under draft rights review. Concept approval covers local animation work. Public release and redistribution require separate owner approval.

### Illustrated backgrounds

The [approved set](concepts/starter-backgrounds/README.md) consists of six single-layer PNGs. Each uses the original asset ID with version `2.0.0`. The package preserves the approved pixels (1672 × 941, or 1671 × 941 for the classroom). Bounds are in 1920 × 1080 design units. The existing renderer fits each image to the 16:9 viewport and draws actors, charts, labels and captions separately. The backgrounds stay fixed during camera movement. Each catalog entry includes a 320 × 180 preview and a suggested template tag.

The [integration tests](../apps/cli/src/commands/backgrounds.integration.test.ts) compare built bytes to approved images, verify frame references and check that missing versions fail. The [demo](../README.md#illustrated-backgrounds) uses fictional figures. Background [provenance](../packs/starter-v2/rights/backgrounds.txt) is recorded separately from presenter rights.

## 5. Starter pack backlog
Counts below proposed; not actual content.
| Group | Deliverable |
|---|---|
| Rigs | 1 humanoid skeleton; presenter-a/b skins; front/three-quarter consistent orientation (choose one per rig) |
| Faces | neutral, happy, concerned, surprised; 8 mouth sprites each per expression set if necessary; blink states |
| Backgrounds | studio, office, classroom, city, abstract technology, neutral finance grid |
| Props | laptop, phone, desk, chair, book, board, coin, wallet, graph panel, document, arrow, light bulb, cloud, server, shield, database, magnifier, clock, globe, pointer |
| Motion presets | idle, talk, listen, point-left/right, nod, shake-head, wave, think, surprised, walk-in-place, sit |
| Camera | static, slow push, pull back, pan left/right, follow target |
| Transitions | cut, fade, crossfade, slide-left, slide-right, wipe |
| Templates | presenter, dialogue, title, comparison, chart, diagram |

Create a design sheet before art: 16:9 safe area 5% margins, palette and line thickness, typography, scale, light direction, shadows, body proportions, asset IDs. Include neutral dark/light themes as parameters only if readability verified. Finance and tech templates must render dynamic charts and labels programmatically. For walk, root movement is separate from gait. Avoid complex deformation for MVP.

## 6. Rights and commercial pack strategy
PixiJS and AssetPack MIT licenses cover software, not distributed visual art. Spine optional with restricted license, not bundled. Choose original artwork first to avoid inherited obligations. For third-party CC0/OFL/CC-BY assets verify exact license, attribution and source redistribution requirements before acceptance; do not assume an entire website has identical licensing. Avoid NC/ND content in commercial editable packs. Font license may have reserved-name rules. Proposed model: open-source engine plus separately licensed original premium packs. Do not publish or set license policy without owner approval. Maintain rights register and SBOM; audit at pack publication.
