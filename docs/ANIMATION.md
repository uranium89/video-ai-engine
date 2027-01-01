# Rigging and animation system
Version 1.0.0-draft

## 1. Time model and evaluation
All timeline positions and durations use integer frames, half-open [start,end). Evaluate global frame f at t=f/fps; scene-local frame f-scene.start; clip phase is computed from absolute local time. No requestAnimationFrame delta, Date.now, mutable RNG, or accumulation of prior poses in final render. Renderer may reuse display objects but must reset every animated property explicitly on each sample. Stable evaluation at f=0, reverse seeks, chunk entry, and repeated f. Animated previews may skip frames; export never skips.

Animation layer order: bind pose → base skeletal clip → additive gesture → expression slots/face → lip-sync mouth slot → camera/world transform → screen overlay. In v1 source tracks can select one base motion and expressions; overlapping base tracks invalid. Optional additive motions later with explicit channel masks. Stable precedence and tie-break by sorted track ID; avoid accidental double transforms.

Linear interpolation for scalars; discrete values hold previous key. Rotation uses shortest signed angle unless explicit unwrapped rotation in internal clip format. Easing allowlist: linear, step, easeInQuad, easeOutQuad, easeInOutCubic, easeOutBack; normalized input clamped 0–1, deterministic pure functions. Scale/opacity clamped to documented allowed range. Multiple same-property tracks in same layer invalid. Keyframes sorted unique frame index, first key frame 0, last terminal at durationFrames-1. A 1-frame clip has one key at 0.
Loop modes: once (hold last pose), repeat (local frame mod duration), pingpong (period 2*(duration-1), handle single frame). Blend transitions explicitly sampled from both poses as function of frame; no previous pose dependency. Interpolate angles consistently and use discrete attachment switch at weight ≥0.5. Do not blend different skeleton versions.

## 2. Custom FK skeletal rig
MVP is cutout 2D procedural rig, no IK or weighted skin mesh. Pixi containers represent bones or flattened slot transforms; the pure rig package computes transforms first for tests. Rest pose local 2D coordinates in pixels, x right/y down; rotation degrees clockwise, math converted once to radians; transforms T*R*S. World_i = World_parent*Local_i. Object position/scale maps rig root to scene. Bone parent graph topologically sorted, one root, no cycles; slot attachment matrices applied once. Slot draw order is explicit and independent of bone traversal. Never use negative rig scale implicitly (mirror via documented top-level transform, test hands/face).

Illustrative minimal rig (not a full character):
```json
{
  "id": "starter.humanoid",
  "version": "1.0.0",
  "designHeight": 900,
  "bones": [
    {"id":"root","parent":null,"x":0,"y":0,"rotation":0},
    {"id":"torso","parent":"root","x":0,"y":-360,"rotation":0},
    {"id":"head","parent":"torso","x":0,"y":-220,"rotation":0},
    {"id":"arm-r","parent":"torso","x":90,"y":-100,"rotation":0},
    {"id":"forearm-r","parent":"arm-r","x":0,"y":110,"rotation":0}
  ],
  "slots": [
    {"id":"body","bone":"torso","z":0,"attachment":"body"},
    {"id":"face","bone":"head","z":10,"attachment":"face-neutral"},
    {"id":"mouth","bone":"head","z":20,"attachment":"mouth-rest"},
    {"id":"hand","bone":"forearm-r","z":30,"attachment":"hand"}
  ]
}
```
Full humanoid includes pelvis, torso, neck/head, arms/forearms/hands, thighs/shins/feet, face/eyes/brows/mouth slots, back/front z variants. Skin supplies attachment sprite ref, pivot and local offset. Actor origin at ground contact, stable height. Rig compatibility exact skeleton ID/version; no generic retargeting MVP. Validate required slots, missing sprite, atlas crops, draw order, finite transforms and limits; parent transforms unit-tested with known points.

### Front-facing presenters

The [2.0.0 skins](ASSETS.md#animated-presenters) reuse the 1.0.0 humanoid and all twelve starter clips. Both render paths pass the verified skins into `evaluateLockedFrame(lock, frame, skins)`. The renderer uses the resulting world transforms and texture rectangles directly. The original 1.0.0 characters keep their single-image animation path.

The front-facing walk lifts alternating knees, keeping shoe scale constant. Sitting lowers the hips and brings both hands forward. The point, wave, think and talk gestures select hand art at the midpoint of each blend. A new motion blends from the previous endpoint for up to a quarter second, capped at one third of the incoming clip. Gaps ease back to the resting pose. Independent blink and brow layers stay attached to the head. Only a speaking actor with lip sync enabled uses the locked mouth schedule, bounded by both the clip and its actual sample count. At the end the expression supplies the mouth again.

The [pose tests](../packages/rig/src/presets/presenters.test.ts) cover frame rates, attachment switches, gaps and foot scale. The [pack integration tests](../apps/cli/src/commands/presenters.integration.test.ts) cover legacy selection, preview requests, facial states and invalid assets.

## 3. Motion clip format
```json
{
  "id": "starter.nod",
  "version": "1.0.0",
  "skeleton": "starter.humanoid@1.0.0",
  "fps": 30,
  "durationFrames": 30,
  "loop": "once",
  "channels": [
    {"bone":"head","property":"rotation","keys":[
      {"frame":0,"value":0,"ease":"easeInOutCubic"},
      {"frame":12,"value":12,"ease":"easeInOutCubic"},
      {"frame":29,"value":0,"ease":"linear"}
    ]}
  ]
}
```
Clip fps is authoring basis, resample by exact rational time with normalized progress; floor for hold, float interpolation for numeric keys. Engine derives speed from source frames/project frames and declared loop; source JSON first version specifies clip duration via timeline range and compiler defines time fit for once clips (stretch full motion across requested duration); repeat preserves authored time at rate 1.0. A repeat started at scene frame X starts phase 0. Character skin supplies all attachment names. Use neutral pose as fallback only for omitted channels, not missing motion references. Clip bounds tested against extreme poses; avoid collision logic/physics in MVP; author safe presets.

## 4. Facial animation & Azure lip sync
Frozen event:
```json
{"offsetTicks":1200000,"id":5}
```
Provider viseme IDs are a set of 22 for supported voices (0–21); mapping to art is an explicit approximation, not universal phoneme equivalence. See [Azure viseme documentation](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-speech-synthesis-viseme). Proposed starter mapping: 0 rest; 1,2,3,9,10,11 open; 4,6,14,21 wide; 5,13,15,16,17,19 narrow; 7,8 rounded; 12,20 tongue; 18 teeth. This is only a visual grouping to tune with sample speech, not a linguistic claim. Provide eighth mouth state 'closed' for authored pause/expressions; adjust mapping based on reviewed samples. Each skin manifest contains its own exhaustive map including fallback rest and all supported sprite names. Validate 0..21 and do not assume Vietnamese/English emit same patterns or all events. Check selected Azure voice capabilities in a live opt-in test.

Schedule from audio offsets ticks with first frame at/after event: sceneStart + speechStart + ceil(ticks*fps/1e7). If multiple events map to same frame, latest provider timestamp wins, stable input sequence tie break. Initial rest before first event; mouth returns rest at actual audio end, not scene end. MVP holds sprite until next event; optional frame-absolute crossfade/pose blending later. No accumulating mouth state. No event means fail if lipSync required, otherwise neutral and warning. Blinks deterministic scheduled from project seed and actor ID with non-overlapping manual intervals; keep blink independent of speech. Use same words for captions; provider word boundaries might include punctuation, filter boundaryType and preserve visible text without breaking Unicode combining characters.

## 5. Camera, transition and effects
Camera transforms world around viewport center; zoom >0, pan interpreted as camera center target in world coords; compute position from absolute keys. Screen overlay captions unaffected by camera. Follow target uses pure sample of target transform at current frame; smoothing via finite analytic interpolation, no per-frame integrator. Parallax factor applied to translation relative to reference camera; ensure layer coverage.
Transition source scenes consecutive with no overlapping timeline source. In v1 transition is explicit incoming in-scene duration; crossfade/slide/wipe sample previous scene's final pose held static while current plays (no duplicate audio). At start progress 0, last transition frame progress 1 for duration≥2; 1-frame transitions become cuts. First scene cut only; duration≤scene length. Fade transitions from/to background color as template rule; cut duration 0. Audio remains independent, no implicit fade.
Particle presets use stateless keyed PRNG (algorithm specified and tested) keyed by seed, scene, emitter, particle index; birth frames deterministic, position analytic with age, finite lifetime and max count. No physics, nondeterministic shader noise or frame-time dependencies. Include seed/version in lock. Test exact same frame from cold state, seek backwards, and chunk boundaries.

## 6. Template animations
Presenter: idle breathing, speech and explicit pointing gesture presets; reserve text safe area.
Dialogue: two actors at distinct positions, one active speaker clip at a time in MVP.
Title: accessible text reveal, opacity/position deterministic; no flashing.
Comparison: two aligned columns, fixed units, staggered reveals.
Chart: exact dynamic values and labels, stable scale, zero baseline for bars unless explicit domain with warning.
Diagram: layout deterministic, stable node order, edges and labels; no unseeded simulation.
All transitions, gestures and presets have IDs and metadata so agent does not need to know Pixi internals.

## 7. Testing
Unit: transform hierarchy and rotations, loop boundaries, simultaneous overrides rejected, angle interpolation, same sample after seek, deterministic particles; all 22 mapping entries present. Visual: contact sheet of each actor neutral/happy/concerned/surprised, blink, mouth states, all motions sampled at 0/25/50/75/100%, rig-sprite pivot, occlusion and clipping. Integration: frozen speech with events at clip start/end and multiple events per frame; compare mouth sprite frame schedule; voice overrun fails; captions stay legible. Profile max joint count and active actors. No claim of realism until creator QA.

## Starter cutout acting and staging

For articulated presenters the performance pass follows the authored clip and precedes
the existing pose blend. Use anticipation before pointing, nodding and reacting,
overlapping wrist and head movement during gestures, and subtle breathing at rest.
Sample looping accents from clip time and one-shot accents from normalized track time.
Keep the stance foot planted, preserve shoe size and compensate torso stretch in
width. A seated hold stays seated. Check all twelve motions at 24, 30 and 60 fps,
including cold seeks, loop boundaries and single-frame tracks.

In preview and export, use a warm key and cool edge shade behind the cast, layered
contact shadows under the feet and offset shadows on props. Leave screen text and
captions outside lighting. This changes rendered pixels for existing locks with
the updated renderer. Asset files and timeline formats remain unchanged.

For both 2.0.0 presenters, split the rolled cuff from the sleeve at its atlas seam.
The shoulder drives the upper sleeve and the forearm drives the cuff around the
elbow. Draw the forearm above the elbow and under the cuff. When blending across
opposite elbow bends, open through neutral instead of wrapping through 180°.

The shoulder rises with a lifted arm. A thinking presenter starts to open the
elbow in the final quarter second before a different, adjacent gesture. Larger
changes such as sitting use up to 0.46 seconds for the blend, capped at a third
of the incoming track. Walking lifts one knee along a shallow outward arc while
the opposite sole stays planted. The 30 fps two-presenter regression sequence
checks wrist and elbow attachment, ground contact and wrist travel under 60
design pixels per frame at unit scale. This bound applies to that sequence only.

### Presenter fabric deformation

Both starter 2.0.0 presenters use an 8 × 16 grid per deformable strip in preview
and export. The renderer samples the blended pose each frame, so seeking requires
no simulation history. Arm lift pulls the corresponding jacket shoulder upward.
Torso lean shifts the waist, and signed elbow flexion compresses the inside of
the sleeve and rotates the crease direction when the bend changes sign. Knee
folds respond to both shin rotation and thigh shortening because front-facing
sitting can have zero shin rotation. At rest the grid is flat and folds disappear.

This changes rendered pixels without changing locks, artwork, bone transforms
or other skins. The [grid tests](../packages/renderer/src/stage/cloth.test.ts)
check rest positions, UV stability and triangle orientation under load.

### DragonBones skinning

The two 2.0.0 presenters use [local DragonBones armatures](adr/006-presenter-skinning.md)
by default. The renderer builds weighted mesh displays from verified atlas strips
in memory. The existing pose controls the shoulder, elbow, sleeve and knee bones.
The weighted vertex displacement is added to the procedural grid before the
world transform. No new artwork or changes to project JSON are required.

To compare with the procedural mesh, set `VIDEO_RIG=mesh` on the preview or render
command in the [presenter example](../README.md#animated-presenters). Use the
same setting to resume a job. Each mode has a separate job key. Compare preview
and export pixels on the same GPU backend.
