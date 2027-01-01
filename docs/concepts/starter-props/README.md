# Starter props and icons

Approved for individual transparent generation and starter 2.0.0 integration. The sheet covers all 20 props in the [original starter pack](../../../packs/starter/pack.json). Each column corresponds to one prop. Read the table from left to right and prepend `starter.prop-` to each name for its catalog ID.

![Twenty prop concepts arranged in four rows of five](concepts.png)

| Row | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- |
| Workplace | `desk` | `chair` | `laptop` | `phone` | `document` |
| Classroom | `book` | `board` | `globe` | `clock` | `light-bulb` |
| Finance and trust | `coin` | `wallet` | `graph-panel` | `magnifier` | `shield` |
| Computing and navigation | `cloud` | `server` | `database` | `arrow` | `pointer` |

## Scale check

The same sheet at approximately 160 pixels per cell, the original pack’s design size.

<img src="concepts.png" width="800" alt="Props at starter pack scale">

At approximately 64 pixels per cell, check the server against the database and the direction arrow against the pointer.

<img src="concepts.png" width="320" alt="Small prop silhouettes">

## Reference art

The chair and desk echo the office furniture. The board and globe borrow the classroom’s jade and gold. The symbols pick up the cobalt, teal and marigold from the hosts and title background. The graph panel is a symbol. Actual data charts remain separate.

![presenter-a](../../../packs/starter-v2/previews/presenter-a.png) ![presenter-b](../../../packs/starter-v2/previews/presenter-b.png) ![office](../../../packs/starter-v2/previews/office.png) ![classroom](../../../packs/starter-v2/previews/classroom.png) ![abstract-tech](../../../packs/starter-v2/previews/abstract-tech.png)

## Generation prompt

Built-in ChatGPT Images, with the five references above in order. The slate background is for review. This sheet is separate from the runtime packs.

<details>
<summary>Concept sheet prompt</summary>

```text
Create a single beautifully art-directed concept sheet of EXACTLY TWENTY distinct illustrated props for an animated explainer series. Landscape 5:4 ratio. Perfectly regular invisible grid of FIVE columns by FOUR rows, 20 equal square cells. One standalone object centered per cell. Evenly spaced. Each illustration occupies about 72% of its cell in the longest direction with consistent visual weight. Matte uniform muted dark slate blue #23364E background across the whole sheet. No labels, dividers, borders, cards, disks behind icons, words, numbers, typography, logos or watermark anywhere.
References 1 and 2 are the two presenters. Use their illustration language only. References 3 and 4 give the actual set design, in particular the desk, chair, chalkboard and globe. Reference 5 gives the accent colors and graphic curves. Do NOT draw people, faces, rooms, or scenes.
Aim for the charm and specificity of hand-drawn animation model sheets, sophisticated flat editorial cel illustration. Confident tapered ink-navy outlines, clean sculpted silhouettes, flat color planes, one crisp darker shadow tone per material, delicate warm rim light on upper left edges, gentle corners. Color harmony of cobalt blue, turquoise teal, rich marigold, warm ivory and honey oak. Limited detail, instantly identifiable at 64 px, attractive with a little personality. Gentle three-quarter view on physical objects, straight-on for symbols. No photorealism, gradients, volumetric 3D emoji, blur, glow, ground shadows or glossy sticker outlines.
Follow these four rows EXACTLY, from left to right.
ROW 1 (workplace): 1. Bare honey oak writing desk with slim navy legs and one drawer, completely empty. 2. Sculpted teal upholstered office chair with dark tapered legs like the office. 3. Open cobalt laptop with simple pale blue glass screen and navy keyboard. 4. Modern upright smartphone with teal case, blue glass and one diagonal reflection, blank. 5. Ivory single document page with turned golden corner and three short navy placeholder lines.
ROW 2 (classroom): 1. A closed cobalt hardcover book with cream page block and gold ribbon bookmark. 2. A blank deep jade chalkboard with honey wood frame and short wooden easel feet. 3. Physical turquoise school globe with cream continents on a brass tilted meridian stand like the classroom. 4. Round analog clock with ivory face, cobalt rim and two hands at ten past ten, simple tick marks and NO numerals. 5. Amber idea light bulb with dark filament, metal screw base and three short golden rays.
ROW 3 (finance and trust): 1. ONE chunky marigold gold coin slightly turned, concentric raised rim, a diamond embossed in center, no currency lettering. 2. Cognac leather wallet with brass clasp and a teal card peeking out. 3. A rectangular light ivory graph panel with exactly three ascending blue and teal bars inside, NO axes, arrow or numbers. 4. Round magnifying glass with sky blue lens, gold rim and dark blue handle pointing down-right. 5. Strong teal heraldic shield with an ivory checkmark.
ROW 4 (computing and navigation): 1. One simple warm white cumulus cloud with cool blue cel shadow. 2. Compact stack of three blue rectangular server rack units, little gold indicator lights. 3. A turquoise cylindrical database stack of three stacked disks with elliptical top. 4. A bold chunky horizontal golden arrow pointing directly RIGHT with a short wide shaft. 5. A distinct classic ivory mouse cursor pointing diagonally UP LEFT with a cobalt offset shadow and three tiny golden click rays.
Keep the 5 by 4 spacing precise and constant. No extra objects.
```

</details>

## Individual artwork

Each [pack PNG](../../../packs/starter-v2/source/props) is a 400×400 RGBA texture with a 160×160 catalog preview. The larger texture leaves room for scaling within the existing 4096-pixel atlas limit. Each prop keeps its original 160×160 logical bounds and centered anchor. See the [catalog examples](../../CREATOR_PLAYBOOK.md#2-catalog-query-examples).

ChatGPT Images used the approved sheet as a reference, with transparency enabled for each separate generation. The names and one-based positions come from the table above.

> Extract and faithfully reproduce ONLY the {name} in row {row} column {column} of the approved sheet. Exactly match silhouette, colors, details, navy outline, angle and flat illustration. One single centered object filling 88% of a square canvas with even padding. True transparent alpha outside, fully opaque object. No backdrop, ground shadow, other icons, labels or border.

The first board had a transparent writing surface. The selected replacement used this prompt.

> Only the classroom chalkboard icon from row 2 column 2. It has a rich emerald jade green solid slab with a subtle diagonal lighter green reflection across the middle like the phone screen, darker green bottom edge. Like an enamel plaque, 100% filled in with rich emerald teal. Blank, no text. Honey oak frame with short angled wooden feet. Navy outline. No other objects. Square canvas object fills 85% width transparent background.
