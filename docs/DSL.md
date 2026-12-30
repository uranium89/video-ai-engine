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
| motions | target actor, exact preset, local start/duration, one base at a time |
| expressions | target actor, named expression, local start/duration, no overlapping same channel |
| speech | actor, voice, locale, plain text, local start/duration, lipSync requirement |
| camera | preset, duration within scene, explicit start and end center/zoom |
| transition | incoming kind and duration, first cut only |
| content | template-specific shape, see below |

Source times integer frames. Start inclusive, end exclusive. Scenes are consecutive so no scene-level gaps/overlaps. Global frame = sum(previous scene durations)+local frame. Each actor motion/expressions may leave gaps with bind pose/neutral. Speech clips non-overlapping scene-wide, within scene bounds and target known actors. Actual audio cannot exceed allocated clip. No project-level media paths/URLs, arbitrary shaders, JavaScript, eval expressions, network instructions, private keys or SSML. Use safe plain text and sanitized voice/style parameters. Template IDs and asset refs resolve through approved registry. Font selected by template pack and locked; display all required glyphs. All visible labels and text are input, not invented by template.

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
Add non-overlapping audio SFX/music clips only from approved assets; add additive gestures, multiple cameras, custom trusted templates and rich typography on demonstrated use cases. Custom code, unsafe expressions and remote URLs remain outside untrusted DSL. v1 readers reject unknown versions and keys; migrations never overwrite original.
