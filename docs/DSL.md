# Video JSON DSL v1
Version 1.0.0-draft

The accompanying schemas/project.schema.json is the executable structural contract; examples/project.json is a source fixture. It does not include actual textures, speech or renderer. Implement additional semantic checks below; passing schema alone is insufficient. Use Ajv 2020-12 strict mode, allErrors=true, no coercion/default mutation, reject unknown fields. Generate TS contracts from validated schema or test type/schema alignment. Maintain incompatible changes under new schemaVersion; explicit migration command with preview diff.

## 1. Source semantics
| Field | Contract |
|---|---|
| schemaVersion | 1 |
| id | lowercase identifier |
| profile | width/height even, fps 24/30/60, <=4096 dimensions; default target examples 1920x1080/30 |
| seed | uint32 deterministic input |
| scenes | ordered, consecutive; start calculated from durationFrames sums; 1–200 |
| template | one of six trusted template types, no custom code |
| background | exact catalog ref |
| actors | unique scene IDs, compatible rig, explicit position [x,y] in pixels with ground anchor, scale, z |
| props | optional [standalone props](#standalone-props) with scene-local keyframes |
| motions | target actor, exact preset, local start/duration, one base at a time |
| expressions | target actor, named expression, local start/duration, no overlapping same channel |
| speech | actor, voice, locale, plain text, local start/duration, lipSync requirement |
| camera | preset, duration within scene, explicit start and end center/zoom |
| transition | incoming kind and duration, first cut only |
| content | template-specific shape, see below |

Source times integer frames. Start inclusive, end exclusive. Scenes are consecutive so no scene-level gaps/overlaps. Global frame = sum(previous scene durations)+local frame. Each actor motion/expressions may leave gaps with bind pose/neutral. Speech clips non-overlapping scene-wide, within scene bounds and target known actors. Actual audio cannot exceed allocated clip. No project-level media paths/URLs, arbitrary shaders, JavaScript, eval expressions, network instructions, private keys or SSML. Use safe plain text and sanitized voice/style parameters. Template IDs and asset refs resolve through approved registry. Font selected by template pack and locked; display all required glyphs. All visible labels and text are input, not invented by template.

### Standalone props

Every template accepts an optional `props` array of up to 64 instances. Omit it to preserve existing locks. Use the normal lock, preview and render commands. The provisional `render-slice` command rejects scenes with props.

```json
{
  "id": "idea", "asset": "starter.prop-light-bulb@2.0.0",
  "position": [960, 580], "scale": 0.4, "z": 0, "opacity": 0,
  "keyframes": [
    { "frame": 22, "position": [960, 318], "scale": 2.1, "opacity": 1, "rotation": 8 },
    { "frame": 30, "position": [960, 350], "scale": 1.9, "rotation": 0 }
  ]
}
```

- Each instance requires a unique `id` among the scene's actors and props. Multiple instances can use the same exact `asset` version.
- Required `position` places the catalog anchor in scene pixels before camera movement. Each coordinate ranges from −4096 to 8192. Required `scale` (0.05–5) multiplies catalog dimensions. Both starter versions use centered 160×160 logical bounds.
- Required integer `z` (−100 to 100) shares actor depth. Higher values draw later. Ties sort by primitive ID, placing props after actors at equal depth. Check placement against template panels and captions visually.
- Optional `rotation` uses clockwise degrees (−3600 to 3600, default 0). Optional `opacity` ranges from 0 to 1 (default 1).
- The base pose is frame 0. Omit `keyframes` for a static prop or add up to 256 strictly increasing integer frames from 1 through durationFrames − 1. Each key sets at least one of position, scale, rotation or opacity. Other fields hold their preceding values. Interpolation is linear, including full rotation turns. The last pose holds to scene end. See the [complete example](examples/props-v2.json).

## 2. Template contract
The scene content object uses a tagged union with kind equal to scene.template. All templates have immutable engine expansion version included in lock. Actor count/layout requirements:
- presenter: 1 actor; content heading, optional body. Position actor to one side of panel; template checks text collision.
- dialogue: 2 actors, content optional heading; one speaker at a time.
- title: no actors, heading required, optional body.
- comparison: no actors, heading, exactly two items with label, value and unit, same unit; aligned columns.
- chart: 0 or 1 presenter; heading, yLabel, unit, series (one or more unique labels with finite numeric values), chartType bar or line. Stable category order; bar baseline zero, signed values allowed; line positions by category order. No fabricated zero/missing datapoints. Display labels and units. No arbitrary chart code.
- diagram: 0 or 1 presenter; heading, nodes/edges. Node IDs unique, all edges reference existing nodes. Layout fixed grid, order from array; reject overlapping/out-of-bounds labels instead of naive overflow.
Each expansion emits primitives (text, image, shape, line, actor) with stable IDs and z, plus tracks. Template font size and margins are responsive to profile dimensions relative to 1920×1080; output aspect outside 16:9 may be rejected by v1 templates. 5% safe margins. Overflow error with pointer; shrink to minimum readability threshold then reject, never clip. Captions overlay within safe area.

## 3. Semantic validation algorithms
- Cross-field: even dimensions, 16:9 MVP; total duration <=30 min; unique scene/actor IDs; global safe integer bounds; no duplicate chart/node labels; validate dimensions and profile.
- Resolve each ref at exact version and load validated catalog with rights, type and skeleton constraints; enforce engine compatibility, SHA-256 and full dependency DAG. Validate required attachments, glyph coverage and supported motions. Unknown template/voice fails with suggested valid IDs, not substitution.
- For each local interval check start>=0, duration>=1 (cut exception), end<=scene.durationFrames. For transitions check first cut and cut duration=0, incoming duration<=scene length. Camera start+duration<=scene length, zoom within allowed bounds, target coordinates valid. Actor scale/position and template layout safe bounds validated via sampled poses; initial actor position must lie within frame unless authorized offscreen entrance (not in MVP).
- Sort intervals by start then stable source identity. Sweep to reject conflicts: base motions per actor, expressions per actor, all speech scene-wide. Different channels can overlap; mouth wins over expression mouth while speaking.
- Prepare speech independently then verify actual audio fit, event monotonicity/order, audio hash and metadata. Missing required visemes invalid. Warn when optional lip sync degraded. Lock only prepared speech.
- Compile expansion and deterministic schedules, validate output node budget and unsupported operations. Refuse final preview placeholders. Canonical hash includes exact inputs, expanded template version, resolved packs and speech. No write to source.

## 4. Error and agent protocol
```json
{
  "valid": false,
  "errors": [
    {"code":"UNKNOWN_ASSET","path":"/scenes/0/actors/0/asset",
     "message":"Exact asset version not in approved catalog",
     "hint":"Run video assets list --kind character --json"}
  ],
  "warnings": []
}
```
Reserved errors: SCHEMA_INVALID, DUPLICATE_ID, UNKNOWN_ASSET, RIGHTS_DENIED, RIG_INCOMPATIBLE, UNKNOWN_TARGET, RANGE_INVALID, TRACK_OVERLAP, VOICE_UNSUPPORTED, SPEECH_OVERRUN, VISEME_MISSING, TEMPLATE_OVERFLOW, INTEGRITY_FAILED, BACKEND_UNAVAILABLE, RESOURCE_LIMIT. No sensitive provider payload in error. Sort errors by path/code. Agent workflow: list catalog → draft JSON → validate → fix based on errors → request billable preparation if needed → lock → preview → render. Never invent available assets. Limit correction attempts, escalate if content requirements conflict.

## 5. Example
Use examples/project.json (10s design, 300 frames, two scenes, presenter and chart). All IDs are planned starter pack assets; structural validation passes, semantic validation requires actual pack, voice and speech. Mock TTS is intended for tests; production voice is chosen after live Azure verification. Use source fixture as a seed for CLI and smoke tests rather than a finished video.
Source vs lock: lock replaces scene templates with generated primitives and frame schedules, asset references with manifest and blob hashes, speech requests with frozen audio and timing hashes. Preserve source hash, exact tool/profile versions and compiled frame count. Define and validate lock schema as M2 task; reject unsupported version rather than loading arbitrary JSON. Lock is not executable JS.

## 6. Future versioning
Add additive gestures, multiple cameras, custom trusted templates and rich typography on demonstrated use cases. Custom code, unsafe expressions and remote URLs remain outside untrusted DSL. v1 readers reject unknown versions and keys; migrations never overwrite original.

### BR-AUD-01 — Optional soundtrack
Approved scope C. Projects without audio fields retain their original locks. Set
`autoAudio: true` to classify scene text locally, choose one continuous score and
place effects at visual or narration cues. Explicit project music wins over automatic
selection. Scene music replaces the bed for that scene. An explicit scene sfx list
(including []) replaces automatic effects. Music, narration and effects may overlap.
Resolve exact catalog versions and freeze all placements in the lock. Reject missing,
wrong-kind, unauthorized or out-of-range cues. Preview and export use one 48 kHz mix.

The offline classifier compares Vietnamese and English words from scene content,
prop IDs and speech with short text prototypes using cosine similarity. It picks
one score for the project and one effect per scene. The effect starts at the
matching speech clip, first prop opacity reveal, first motion or transition midpoint,
in that order. With no match it uses calm piano and a whoosh or pop. This small
vocabulary can miss context. Inspect the lock's `audio` array and override as needed.

Use `music` on a project or scene. All controls except the exact asset ref are optional.

```json
{ "asset": "audio.lofi@1.0.0", "volume": 0.22, "loop": true, "ducking": true,
  "fadeInFrames": 15, "fadeOutFrames": 30 }
```

Default music gain is 0.22, loop and ducking are on. Manual fades default to zero.
Automatic music fades in over half a second and out over one second. Each uninterrupted
segment applies linear fades. Project music resumes at its global offset after a scene
override. Ducking lowers music to 30% of its gain during decoded speech clips with
50 ms attack and 250 ms release. A soft limiter handles peaks above 0.95.

Use `sfx` on a scene, e.g. `[{"asset":"audio.click@1.0.0","startFrame":12,"volume":0.45}]`.
Up to 64 one-shots start at scene-local frames and stop at source or scene end.
All gains are linear from 0 to 1. Default SFX gain is 0.45. Preview uses the same
speech cache as render (override with `--cache-dir`). Use lock and render for audio.
The provisional render-slice command rejects it.

See [available sounds](../packs/audio/pack.json). Custom audio assets require a single
canonical PCM16 mono WAV at 48 kHz with a 44-byte header, rights metadata and a pack
build. The bundled Sound pack follows the starter draft rights convention and needs
owner review before release. Tests cover planning in audio.test.ts, mixing in
soundtrack.test.ts and authenticated seeking in server.integration.test.ts.
