# Explainer scene library

[Browse all 30 templates and 340 assets](../packs/explainer-v1/README.md) · [Editable demo](examples/explainer.json)

Use this library for 1920 × 1080 explainers. Each recipe specifies a background, hosts, heading and ordered object placements with timed reveals. The authoring helper emits ordinary schema v1 title, presenter or dialogue scenes. Keep the generated JSON editable. Do not put a recipe name in the DSL `template` field.

## Build and render

From the repository root after the normal project setup, build the starter dependency and explainer catalog. Keep both packs available through export.

```sh
pnpm build
node apps/cli/dist/index.js assets build packs/starter
node apps/cli/dist/index.js assets build packs/explainer-v1
node apps/cli/dist/index.js assets list --pack packs/starter --pack packs/explainer-v1 --kind prop --tag science --json
mkdir -p out/explainer
node apps/cli/dist/index.js validate docs/examples/explainer.json --pack packs/starter --pack packs/explainer-v1
node apps/cli/dist/index.js lock docs/examples/explainer.json --pack packs/starter --pack packs/explainer-v1 --out out/explainer/final.lock.json --provider mock
node apps/cli/dist/index.js render out/explainer/final.lock.json --pack packs/starter --pack packs/explainer-v1 --out out/explainer/final --jobs-dir out/explainer/jobs --backend webgl --encoder auto --chunk-frames 60 --cleanup-frames --json
```

The silent demo gives each scene two seconds at 30 fps. Choose a fresh output directory for another export.

## Direct a full script

Use [explainer-director](../.agents/skills/explainer-director/SKILL.md) with a complete script or the approved `kich-ban.md` from [vi-explainer](https://github.com/uranium89/knowledge-bases/tree/main/.agents/skills/vi-explainer). The agent maps narration to `storyboard.md` and uses matching scene IDs in `project.json`. Review visual meaning separately from CLI validation. The heading helper below remains deterministic.

## Compose from Vietnamese headings

Pass one short heading per scene. The helper prints a project to stdout. Validate it before locking.

```sh
node scripts/explainer/demo.mjs "AI học thế nào?" "Chuỗi cung ứng" > out/explainer/beats.json
node apps/cli/dist/index.js validate out/explainer/beats.json --pack packs/starter --pack packs/explainer-v1
```

In `@video-ai-engine/templates`, `suggestExplainer(text)` matches Vietnamese keywords with or without accents. The longest whole phrase wins, then catalog order. Uppercase AI distinguishes the acronym from Vietnamese “ai”. Unmatched input returns `undefined` and the script reports the line number. Choose a recipe explicitly for ambiguous topics. The matcher does not generate narration.

Use `createExplainerScene('orbit', {id: 'moon', heading: 'Vệ tinh tự nhiên', subjects: ['planet', 'moon', 'spark', 'spark'], durationFrames: 150})` to get a SceneSource. Assign distinct scene IDs on reuse. Supply one bare prop name per slot in gallery order or omit the entire list. Invalid counts and durations outside 30–108000 integer frames throw RangeError. Default duration is 120 frames. Validate asset references with the CLI. Keep headings short and preview custom text for collisions.

## Artwork and maintenance

The pack includes 120 base pictograms, 180 contextual compositions (monitor, report, location, award, message and search), 30 illustrated backdrops and 10 articulated starter humanoids. Source and runtime redistribution await owner review. See the [manifest](../packs/explainer-v1/pack.json) for rights.

For development, `node scripts/explainer/build.mjs` rasterizes the original artwork using the renderer's Playwright Chromium. Run the catalog build after regenerating art. After compiling template edits run `node scripts/explainer/demo.mjs` without arguments to refresh the example and `node scripts/explainer/gallery.mjs` to refresh the gallery. Run `pnpm test` to verify the artwork and example. Publish changes to released artwork under a new version.

## Directed motion

New calls to `createExplainerScene` add a slow camera push and editable prop tracks.
For example, `createExplainerScene('vital-signs', { durationFrames: 120, cues: [10, 80] })`
starts revealing the heart at frame 10 and the pulse at frame 80. Supply one local
integer frame per slot, from 1 through durationFrames − 2. Align these manually
with narration. Use `motion: 'reveal'` for the original two-key tracks and static camera.
The standard slot IDs let preview and export identify the explainer composition.

[Midnight](examples/midnight.json) is a silent 300-frame example. In a title scene,
the reserved prop ID `trace-loop` paired with `explainer.terminal@1.0.0` draws
a laptop with a Python counter and a moving execution marker. The clock, code,
loop and heading use normalized scene time. The warning is a separate prop
with absolute frame cues. Retime it when changing duration. Use the build and
render workflow above with this JSON and a fresh output directory.

## Narrated scripts on macOS

Build the packs above and the audio pack. With the macOS Samantha voice installed,
run these commands at the repository root. Choose fresh output and jobs folders.

```sh
node apps/cli/dist/index.js assets build packs/audio
node scripts/explainer/direct.mjs docs/examples/midnight.txt out/voiced
node apps/cli/dist/index.js render out/voiced/final.lock.json --pack packs/starter --pack packs/explainer-v1 --pack packs/audio --cache-dir out/voiced --out out/voiced/render --jobs-dir out/voiced/jobs --backend webgl --encoder auto --chunk-frames 60 --cleanup-frames --json
```

The optional last arguments are the installed voice and locale, for example
`Linh vi-VN`. The authoring script uses macOS say and FFmpeg, saves the WAVs
beside the lock and writes project.json and storyboard.md. Keep the WAVs for
offline rendering. The project uses the off-screen speaker `narrator` with
`lipSync: false`. Other speaker IDs must resolve to actors.

- Separate scenes with blank lines. Each line or sentence becomes a speech
  clip. Keep each clip short enough to read as a subtitle. The script measures
  each recording at 48 kHz and rounds its length up to the next 30 fps frame.
- The director matches paragraphs against the Vietnamese catalog phrases.
  Prefix a paragraph with a recipe such as `@orbit` followed by a space to
  override selection. An unmatched paragraph stops compilation. Review the
  generated storyboard for negation, ordering and ambiguous terms.
- The TypeScript helper `directScript(beats, midnightScene)` accepts timed
  clips, a scene ID, durationFrames and optional heading and recipe per beat.
  It uses phrase starts for matching subjects and distributes unmatched props
  across the available phrases. Timing is per clip, without word alignment.
- When neighboring scenes share a prop, matching `morph-` IDs interpolate
  position, scale and angle in screen space during crossfade. Other objects
  dissolve. The laptop recipe also interpolates the loop path into a question
  mark. Use five ordered phrases for clock, typing, counter, warning and
  question as in [midnight.txt](examples/midnight.txt). Other clip counts use
  normalized timing. The automatic laptop match requires code and loop
  vocabulary in English or Vietnamese.
