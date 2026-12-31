# Starter presenter concepts · Round 1

The owner approved both designs for animation under [Issue 016](../../ROADMAP.md). These images are references for the optional version 2.0.0 presenters, separate from the original pack.

## Full-length lineup

Presenter A is on the left. Presenter B is on the right.

![A in a cobalt overshirt gestures toward B, who wears a teal blazer and cream trousers.](lineup.png)

At the size of the [dialogue example](../../examples/fixture-60s.json) viewed at 320 × 180, the 900 px rig at 0.78 scale stands about 117 px tall. This reference shows the pair at approximately that height. It does not show final scene spacing or motion.

<img src="lineup.png" height="129" alt="Small-size comparison of the presenters’ silhouettes and outfits">

## Facial expressions

The top row shows A and the bottom row shows B. Read each row from left to right for neutral, happy, concerned and surprised.

![The presenters show four emotions through variations in their brows, eyes and mouths.](expressions.png)

## Design sheet

| Feature | Shared direction |
| --- | --- |
| Staging | Front-facing adult hosts with a slight turn toward each other. Keep their hands and shoulders clear of each other. In a 16:9 scene, keep the pair inside the 5% safe area. |
| Scale | Aim for about five heads in height. Use the existing 900 px humanoid design height and ground contact between the feet for eventual animation. Compare the pair at the same scale. |
| Silhouette | Give `starter.presenter-a` a swept wave of hair, an open blue overshirt and tapered trousers. Give `starter.presenter-b` a flared bob, a cropped teal blazer and wide ivory trousers. |
| Color | Use the pack’s blue and teal color families. Contrast cream accents and warm skin tones with the dark office backdrop. Use marigold for B’s top. |
| Line and light | Use a few tapered ink contours, roughly 3–5 px at 900 px character height, with thicker brows. Use one flat shadow tone per material and light from the upper left. |
| Typography | Keep character artwork free of labels, lettering and logos. The engine draws text separately. |
| Review | Judge the faces and the shapes of the clothing at full size and in a small preview. Motion and lip sync need a later test with the approved parts in the renderer. |

## Animation artwork

These 240 × 450 previews show the rig in the renderer. [Try both hosts in the dialogue example](../../../README.md#animated-presenters).

| Presenter A | Presenter B |
| --- | --- |
| ![The presenter in blue explains with an upturned palm.](../../../packs/starter-v2/previews/presenter-a.png) | ![The presenter in teal listens with a smile.](../../../packs/starter-v2/previews/presenter-b.png) |

The built-in ChatGPT Images tool used the approved lineup and expression study above as references for [A’s art](../../../packs/starter-v2/source/a/art.png) and [B’s art](../../../packs/starter-v2/source/b/art.png). The blank areas on each head receive separate brows, eyes and mouth layers during animation. The [detail generator](../../../packages/renderer/scripts/generate-presenter-details.mjs) draws those layers, the limbs, gesture hands and joint overlaps in bone coordinates. To regenerate them from the repository root, run `node packages/renderer/scripts/generate-presenter-details.mjs` using the project’s Playwright Chromium installation. This writes both `details.png` files and both `skin.json` descriptors. Rebuild and review the pack before locking a new project.

<details>
<summary>Presenter A animation art prompt</summary>

Use the approved male presenter A from the left of image 1 and top row of image 2. Create ONE transparent PNG texture sheet for a modular 2D cutout animation puppet. Four widely separated painted costume and head parts on a fully transparent background in a 2 by 2 grid. Isolated components only. Faithful to the exact model, crisp cel-shaded vector shapes with clean dark contours and only minimal highlights. Adapt him to a perfectly straight-on symmetrical front pose as in image 2.
TOP LEFT: his full isolated head, with the exact same dark swept quiff, ears, warm tan skin, jawline and nose from image 2. Prepare this as the base plate for separately animated eyes and mouth: OMIT BOTH EYES, ALL EYEBROWS AND THE MOUTH ENTIRELY. Smooth blank warm skin where the eyes, brows and lips will go. Only the small nose remains. No neck or shoulders below the chin. Keep natural opaque facial skin.
TOP RIGHT: his isolated torso costume only, straight on. The same unbuttoned cobalt casual overshirt with collar, breast pocket, dark buttons, light ivory crew neck undershirt from the approved illustration. From the top of the shirt collar to its hem. NO arms, sleeves, head, neck, hands, legs or pants attached. Shoulders end at the armholes like a vest. Two open shirt tails falling naturally.
BOTTOM LEFT: one single detached upper sleeve from his cobalt jacket, hanging vertically down with rolled cuff at bottom, empty. Rounded shoulder cap. No skin or hand.
BOTTOM RIGHT: one isolated cream sneaker from the left character, facing slightly to the right, seen from front three quarters, flat sole horizontal. No leg or pants.
Each piece centered well within its quadrant, ample transparent margin, absolutely no overlap or touching, no lettering, no background, no ground, no glow, no shadows outside the shapes, no visible grid or separator, no woman, no full person or reference portraits.

</details>

<details>
<summary>Presenter B animation art prompt</summary>

Use the approved female presenter B from the right of image 1 and bottom row of image 2. Create ONE transparent PNG texture sheet for a modular 2D cutout animation puppet. Four widely separated painted costume and head parts on a fully transparent background in a 2 by 2 grid in a square. Isolated components only. Faithful to the exact model, crisp cel-shaded vector shapes with clean dark contours and only minimal highlights. Adapt her to a perfectly straight-on symmetrical front pose as in image 2.
TOP LEFT: her full isolated head, with the exact same dark side-swept flared bob haircut with copper edge highlight, round gold stud earrings, medium brown skin, jaw and nose from image 2. Prepare this as the base plate for separately animated eyes and mouth: OMIT BOTH EYES, ALL EYEBROWS AND THE MOUTH ENTIRELY. Smooth blank medium brown skin where the eyes, brows and lips will go. Only the small nose remains. No neck or shoulders below the chin. Keep natural opaque facial skin.
TOP RIGHT: her isolated torso costume only, straight on. The same unbuttoned short teal fitted blazer with smart lapels and marigold crew neck top from the approved illustration. From the top of jacket to its hem. NO arms, sleeves, head, neck, hands, legs or pants attached. Shoulders end at the armholes like a vest. Two open blazer tails falling naturally.
BOTTOM LEFT: one single detached upper sleeve from her teal jacket, hanging vertically down with folded cuff at bottom, empty. Rounded shoulder cap. No skin or hand.
BOTTOM RIGHT: one isolated teal penny loafer shoe with light sole from the right character, facing slightly to the right, seen from front three quarters, flat sole horizontal. No leg or pants.
Each piece centered well within its quadrant, ample transparent margin, absolutely no overlap or touching, no lettering, no background, no ground, no glow, no shadows outside the shapes, no visible grid or separator, no man, no full person or reference portraits.

</details>

## Image source

Generated with the built-in ChatGPT Images tool. No external character reference was supplied. Concept approval does not cover final animation or release rights.

<details>
<summary>Full-length lineup prompt</summary>

Create a single original character lineup for a polished 2D animated explainer series. A landscape character design plate, about 4:3. Exactly TWO adult human co-hosts, one on the left and one on the right, equal visual weight, full length from hair to shoes, shoes on the same baseline. The pair fills the frame vertically with 6% clear space above and below. Plain solid dark slate-blue background (#24364F), no furniture, no scenery, no panels, no words, no lettering, no labels or logos. Leave a clear gap between their hands and silhouettes.

Art direction: sophisticated flat editorial illustration with the warmth and personality of a hand-designed TV animation model sheet. Striking clean silhouettes, sculpted geometric hair, lively and slightly asymmetric dark eyebrows, expressive dark eyes with small cream whites, soft angular noses, warm smiles. Clearly adult proportions stylized to about FIVE heads tall for excellent readability when small. Clean, deliberate curves, crisp solid color fills, selective dark ink contours with tapered ends, one simple cut-paper shadow tone per material, tiny restrained highlights on hair edges for contrast against the navy. Light from upper left. No gradients, texture, airbrushing, gloss, 3D, anime, photorealism or exaggerated caricature.

Left, Presenter A, is a warm, inquisitive man in his early thirties with light warm tan skin, a softly squared jaw, a bold swept-up wave of short midnight hair, and no facial hair. A vivid cornflower blue open chore jacket with rolled cuffs and one patch pocket, ivory crew-neck tee, tailored medium slate-blue chinos, cream low-top sneakers. Natural open smile mid-question, one eyebrow up. One arm bent at the elbow, palm open toward the space between them in a gentle presenting gesture, his other arm relaxed by his side.

Right, Presenter B, is a confident, friendly woman in her early thirties with warm medium brown skin, rich espresso chin-length flared bob with a side part, small round gold stud earrings, defined brows. A vivid jade-teal cropped blazer over a marigold top, high-waisted warm ivory wide-leg ankle trousers, dark teal loafers with light soles. A knowing cheerful smile, head slightly tilted as if listening. Arms relaxed with a slight bend and both hands visible.

Both standing, shoulders and feet mostly facing the viewer with a subtle inward turn, calm welcoming eye contact. Keep eyes, brows and mouths unobstructed. Readable gaps between limbs and body, believable hands, simple folds at the elbows, relaxed balanced stances. Make them look like two distinctive people drawn by the exact same artist for the same show.

</details>

<details>
<summary>Lineup refinement using the first draft as reference</summary>

Refine this same pair of original illustrated presenters on a flat dark slate-blue background for the final character concept sheet. Correct the gaze of BOTH characters. Make them look directly at the viewer, with aligned pupils in both eyes of each face, clear dark brown irises with one tiny pinpoint glint each, no wandering eye, no sideways glances. Preserve their individual warm smiles, expressive brows, confident adult faces and hairstyle shapes. Keep all the clothing, hand gestures, poses, palette, proportions and clean graphic illustration style faithful to this exact image. Keep the same 4:3 landscape framing but allow a little more breathing room around the lineup so there is a clear strip of plain background above the hair and below the shoes, about 6% margin. No text, no added objects.

</details>

<details>
<summary>Expression study using the refined lineup as reference</summary>

Create a companion facial expression study for the two original adult animated presenters in the reference image. Very wide landscape 2:1 character model sheet. Exactly eight complete head-and-shoulders portraits arranged in two evenly spaced horizontal rows of FOUR portraits each. Keep the dark slate blue background color from the reference, with no lines or boxes. The same male host in blue from the reference appears four times across the entire TOP row. The same female host in teal from the reference appears four times across the entire BOTTOM row. Leave enough air in all directions so each hairstyle is completely visible from the top and sides. All eight portraits show the face at the same large scale, nearly straight on, looking toward the viewer with both pupils aligned. Show a little of their shoulders, jacket lapels and shirt necklines. No hands, no lower bodies.

The LEFT TO RIGHT expression order is identical for both rows:
1. Attentive neutral, level relaxed brows and lips gently closed.
2. Warm genuine joy, wide toothy smile, cheeks lifting, smiling open eyes.
3. Concern, inner eyebrows visibly raised and drawn together, worried eyes and a gently downturned closed mouth.
4. Surprise, both eyebrows high, eyes noticeably wide, rounded open O mouth.

Use the reference image as the strict identity and style guide. Preserve the original face shapes, distinctive quiff and side-parted bob with copper edge, skin tones, gold stud earrings, clothing and drawing style. Hold face angle, hair volume and eye spacing steady within each row. Clear and appealing at a small scale. Precise flat shapes, minimal hard-edged shadows, consistent line weight, warm expressive storytelling through the eyebrows, eyes and mouth. No writing, no captions, no symbols, no extra faces.

</details>
