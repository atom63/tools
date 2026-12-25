# Layout: math decomposition, optical verification

The standard way to generate and check a poster layout. It applies to every layout change: the decomposition makes
the layout, and the rendered ink verifies it. A layout that only looks right in numbers is not done.

`npm run verify:layout-optical` (`scripts/verify-layout-optical.ts`) runs it in CI on the type-only generator in
`scripts/layout-optical/generator.html`. That generator is the reference until it is ported into
`src/tools/layout/`, where the same checks then run on the engine's own output.

## 1. Decompose: the numeric pass

A style profile is a set of ranges on eight dimensions: grid, alignment, type ladder, split, contour fullness,
mass and tension, spacing, and direction and face. The interlock profile is the first one.
The generator samples a plan in the designer's own order:

1. Split the title into pieces.
2. Choose the main piece and the ladder.
3. Hang each row on an edge or a character cell of an earlier row.
4. Put the Latin subtitle in the negative space beside a row.
5. Hang the small text.
6. Set the date one section below.
7. Allow one variation, either an outline or an accent.

Candidates are scored against the profile.

Every relation is written down as it is made. There are two kinds:

- `align`: this ink edge sits on that ink line.
- `gap`: from this ink edge to that ink edge is one step.

The written relations are what the verifier checks.

## 2. Solve on ink: the optical pass

Every element is placed by its measured ink, never by its em box or line box:

- **Ink measure.** Each glyph run is rendered once and its ink bounds and ink centre of mass are read from the pixels.
- **Alignment.** Edges align ink to ink. A row that hangs on a character cell aligns to that character's ink.
  Pieces in a row sit on a common ink bottom. A Latin line sits on its baseline, with its descenders hanging,
  level with the row's ink bottom.
- **Gaps.** Every gap is ink to ink and a whole step of the poster ladder. The poster ladder is the DS spacing
  ladder ×2 at an 800 px wide page: tight 8, item 16, group 32, section 48. Rows of the title are tight, or
  item at very large sizes. The subtitle and the small text sit an item away. The date sits a section away.
- **Centre.** The optical centre is half the ink box centre and half the ink centre of mass. It sits on the
  vertical axis at 45% of the page height, slightly above the middle.
- **Size floors.** Small text is never under 13 px on the 800 px page.

## 3. Verify on pixels

The finished poster is rendered again and every element is measured from its own pixel layer. This is
independent of the solver's measurements. A poster fails, and is dropped, when any of these is true:

| Check | Tolerance |
| --- | --- |
| Any `align` relation, ink edge to ink line | more than 2 px apart |
| Any `gap` relation, measured ink to ink against its step | more than 2 px off the step |
| Optical centre against its target | more than 2 px away |
| Ink of two different elements (the lines of one subtitle count as one element) | closer than 6 px (tight step minus 2), or overlapping |

**Negative control.** The same plans are laid out on em boxes. The verifier must reject them. If it passes
them, it is not measuring ink, and CI fails.

**Second opinion.** `npx atom63 spacing <poster.png> --scale 1` from the design system measures the ink bands on its
own. Every gap it reports should land on the ladder.

## 4. Show the proof: the overlay

Every review sample is a pair: the poster on the left and its verification overlay on the right. The overlay shows:

- cyan boxes around the ink of each element;
- magenta dashed lines for the alignment lines;
- the measured gaps in px;
- a cross at the centre target;
- PASS or FAIL with the largest errors.

A relation that is off is drawn in red. `npm run verify:layout-optical -- --out <dir>` writes these pairs. A box
layout and its optical layout side by side show what the optical pass changed.

## 5. Review

Every pair is accepted or rejected by eye. The verdicts narrow the profile's ranges. A rule learned from a review goes into this document or into the profile, not into one-off fixes.

## 6. In the engine

The profiles the reviews passed are layouts of the layer (`layout.solver`), in `src/tools/layout/type/`:

| Layout | Profile |
| --- | --- |
| `interlock` 纯文字 · 咬合 | Title split into pieces of one size (none a single character), interlocked on character ink lines, Latin subtitle in serif italic beside a row or above or below it (a one-row title: above or below), info column, mono date, one variation. Balance: the title's centre of ink mass stays within 12% of the lockup's width from its centre line (the lockups that passed stay inside, the ones judged unbalanced stood at 22%). The lockup's width on the page (50 to 80%) and its height (45 to 60%) passed everywhere, so they are ranges, not gates. Spacing: a Latin line counts from its baseline (descenders hang; the step grows to the next one when they would stand closer than 6 px to the ink that follows), a line above or below the title stands over its first row or under its last, and a lockup with any two facing inks off the ladder (`offLadder`) is dropped. Middle level (`MIDDLE`): ten reference lockups, marked by hand, carry 11 to 15 blocks, 2 to 6 of them with an ink height between the title's (A) and A/4 (a display Latin line, a second phrase, the dates). Up to three lines are set as wide as the title's ink and kept when their ink height lands in that band: the Latin subtitle above or below the title (up to A/1.7), the first part of the small text (up to A/2.5) an item step under the title on its left ink edge, and the date in the Latin face (up to A/2.5) a group step under the lockup. The score adds for up to three such lines. On the page a lockup stands at most 62% of its height (`TALLEST`; the references stand at 29 to 63%); a taller one is solved narrower. Two words of Latin under the title may take a line each, each as wide as the title, so in two sizes. Notch: where a title row ends short of the title's ink, up to two parts of the small text stand beside it, an item step from the row's ink, one on its ink top and one on its ink bottom |
| `stepped` 纯文字 · 阶梯 | One size in Geist and Noto Sans SC, each row hung on a character of a row above, 8 px ink gaps |
| `justified` 页面网格 · 满版 | Every title row and the Latin row span margin to margin in ink; rows shared equally between the top margin and the footer |
| `column` 页面网格 · 竖排标题栏 | Vertical title from the top margin to the bottom margin at one side; Latin, info and date hung on the other side's margin |
| `columns` 页面网格 · 6 栏 | Title on the top or bottom margin; at the other end the subtitle, info and date on a type ladder (below), the info on a column line |
| `vertical` 竖排 · 英文竖转 | Title in one or two vertical columns read right to left, their ink tops on the top margin; info in thin columns beside it on the same line; the Latin subtitle turned a quarter down the far margin; the date on the bottom margin. `layout.pairing` picks the faces (Song or Hei title; serif italic, grotesk capitals or mono capitals). The Latin flat on the foot failed the sample review and is left out |
| `foot` 标题 + 压脚 | The title with its Latin subtitle a group step under it (the head); the info and date as the foot: across both bottom corners, in the corner across from the title, on the title's axis, under the title, following the head, or the head at the bottom right with the small text top left. The subtitle never leaves the title: set large on the foot it failed the sample review. Reading order, a foot on the margin and the foot's reach are measured, not gated: the controls that broke them passed |

The engine measures ink from the glyph outlines, not from rendered pixels: ink boxes from the glyph bounds, the
ink mass from the outline by Green's theorem (the outline's length for an outlined run). A layout is kept only
when the relations it wrote down still hold on the outlines within `TOL / 2`.

`npm run verify:type-posters` (CI and `check:all`) renders every run of 171 engine posters alone in Chromium and
checks the pixels against the outlines: ink boxes within 2 px, no shared pixels between groups, gaps of at
least one tight step, optical centre within 2 px for the centred layouts, and every margin and column relation within 2 px. The page grid is a 24 px margin (3% of the short side), six columns and 16 px gutters. `--out <dir>` writes the poster + overlay pairs. It caught the
first port's mass estimate (half the ink box), which put the optical centre up to 20 px off.

### Picture + lockup

`layout.solver` `picture` sets a tool's picture with an interlocked lockup as one group on the paper. A pair that
is only centred reads as a clump in the middle of the sheet, so it is set against the paper:

- The **type area** is the page inside its margin (`layout.margin`, 48 px at the 800 px short side).
- The lockup is **solved at the type area's width**, never scaled, so its gaps stay on the ladder. When it
  is taller than 46% of the page it is solved again one width down.
- The picture grows until the pair spans the type area from the top margin to the bottom margin (or side to
  side when the width binds first), with the **nearest facing ink** of picture and type a section step (48)
  apart. That gap is measured on the picture's silhouette column by column, not on its box.
- The pair stands on the page's axis, or both left edges stand on the left margin. A picture under 28% of the
  page's height is not set.
- The main title is never outlined whole; an outline is one piece of several (
  `scripts/properties/type-interlock.ts`).

`npm run verify:picture-posters` (CI and `check:all`) renders 32 posters of the subject-mask cut-out and checks
the pixels: gap 48 within 2 px, no shared pixels, the pair inside the type area and filling its height or
width, the picture at least 28% tall. `--out <dir>` writes the poster + overlay pairs. Wide pages and
full-bleed tools keep the `poster` structures; tools that report no fine coverage are measured on the
occupancy grid.

### A picture that cuts into the type or the page

`layout.solver` `behind` and `crop` (`src/tools/layout/type/cut.ts`). A poster with
a picture is judged in **two layers, in this order**: first the type and the picture, then the two together on the paper. Local numbers alone
(an occlusion share, a 48 gap) do not answer the question, so the overlay draws both layers.

- **`behind` 字在图后.** A title of at most three characters, in lines of one size as wide as the type area,
  hung from its top left corner; the picture stands in front on the bottom margin. Layer 1: the picture hides
  10 to 30% of the title's ink and no character more than 40%, counted on the glyphs' real ink (`maskOf`),
  and the small text stays a step (16) clear of the silhouette. Layer 2: a flat picture that cannot reach the
  title bleeds off a side edge and the title drops onto it; no empty band taller than a tenth of the page,
  the pair's optical centre no more than a tenth under (W/2, 0.45 H). Titles of two or three
  characters passed the sample review. Two-line titles of five and six (the picture stood in the middle of a
  line) and a dropped title with a 15% band did not, so longer titles fall back to the pair.
- **`crop` 裁图出血.** An interlocked lockup hung in the type area's top left corner; the picture enlarged past the
  right and bottom edges. Layer 1: the picture's top stands on a line of the lockup (a run's ink top or its
  baseline) and its nearest ink is a section step (48) from the lockup's ink, measured in the distance field
  of the lockup's ink. Layer 2: 10 to 30% of the picture falls under the bottom edge, at least 8% past the
  right one, two thirds of its ink stay on the page; of what fits, the largest. Lockups with an outlined
  piece come last.

The picture's edge is read between the cells of its coverage, and the type's cells are inked where any of
their px is: the date's strokes are thinner than a cell (`scripts/properties/type-cut.ts`).

`npm run verify:cut-posters` (CI and `check:all`) renders 42 posters and checks both layers on pixels.
Wide pages and titles the rules leave out are set as the pair (`picture`).

### Type on a full-bleed picture

A picture that fills its page (the contour map) has no silhouette to stand a lockup beside, and a title
with a ground-coloured outline over it bites holes into the art. `src/tools/layout/type/over.ts` (solver code 16; any of `picture`, `behind`,
`crop` on such a tool) sets it in the same two layers:

- **The two on the paper.** The picture keeps the whole page: its lines run to every edge of its frame and
  it is not scaled. The lockup is the type-only poster's own (`overLockups`: the ranked interlocked lockups, 54–62% of
  the short side wide, solved narrower only where the page is too short), so every rule of that poster holds
  here: tracking, the gap ladder, edges, the middle level. It stands on the page's axis first, as that poster
  does, then hangs on the left or right margin; down the page it hangs on the top or the bottom margin. A
  lockup solved at the type area's width does not work here: its middle lines are tracked to 0.9 em, the Latin
  line falls out of the middle level and the title stands 88% of the page wide.
  The picture then sets its **body** (the mountain) in the band
  the lockup leaves, from a section step (48) off the lockup to the far margin (`ToolCanvas.body`), so the
  head and the foot of the page both carry weight. A body left in the middle of the page with the
  lockup at one end leaves the other end empty.
- **The type and the picture.** The tool hands the layer a line field (`ToolOutput.lineField`: how much of
  each cell its lines take, at most 0.9, and 1 on what type must never cover, the summit mark and its
  height). Of the two ends of the page, the lockup takes the one where its ink box, grown by the halo, covers
  the least of the field, and never a place that holds a kept cell. Every glyph of 64 px ink height or more clears the lines by a
  tight step (8) of paper measured from its ink (`HALO`); an outlined glyph is cleared inside as well. A line
  of smaller type, or one tracked wider than the halo closes, has its whole ink box cleared by the same step,
  so no line of the picture runs between its letters.

A picture that gives no line field is not set this way: filled contour bands and the wall of signs still take
a poster structure (the wall is itself type; it needs its own answer).

`npm run verify:over-posters` (CI and `check:all`) renders 16 posters with the picture and the type alone and
checks on pixels: no px of the picture within the halo of a glyph's ink (within 2 px), the picture unchanged
further than the halo from every glyph and outside the cleared boxes, the lockup inside the type area and on
one of its lines across and on its top or bottom within 2 px, and no more than 12% of the page's height
between the picture's body and the far margin. `scripts/properties/type-over.ts` holds the placement over
generated fields.

### The type ladder

`layout.ladder` sizes the `columns` layout by **ink height**, not by font size: the title is 1 and each level
below is a share of the title's ink height. Han is measured on its ink, Latin from the top of its ink to the
baseline, digits on their ink; a Latin line at the same font size reads a third smaller than Han beside it.

| Ladder | Levels | From |
| --- | --- | --- |
| `fifth` | 1 : .67 : .44 | A perfect fifth per level |
| `golden` (default) | 1 : .38 : .15 | φ² per level, the median of the lockups measured |
| `two` | 1 : .12 | One giant title, one small size |
| `dense` | 1 : .26 : .1 : .065 | One big step, then small ones |

No level goes under 10 px of ink (13 px type). A ladder the text does not fit gives way to a steeper one.
Latin stands on its **baseline**: small text beside a bottom subtitle shares that baseline, and a descender
(g, y) hangs under it (`scripts/properties/type-ladder.ts`). `verify:type-posters` measures
every level on pixels (Han, digits) or on the outline (Latin).

### Faces

The type library holds 12 families picked from 52 specimens, all SIL OFL 1.1. `layout.face` picks one of the
approved sets for `interlock` and `picture`; `auto` is the lockup's first set (`INTERLOCK_STYLES`,
`src/tools/layout/type/interlock.ts`):

| Set | Title | Latin | Small text |
| --- | --- | --- | --- |
| `songLightItalic` | Noto Serif SC Light | Instrument Serif Italic | light |
| `songLightGrotesk` | Noto Serif SC Light | Host Grotesk Light, caps | light |
| `narrowSong` | Noto Serif SC Black at 72% width | Poppins Medium | regular |
| `narrowSongLight` | Noto Serif SC Light at 72% width | Poppins Light | light |
| `heiLightGrotesk` | Noto Sans SC Light | Host Grotesk Light, caps | light |
| `heiPoppins` | Noto Sans SC Black | Poppins Bold, caps | regular |
| `heiMontserrat` | Noto Sans SC Bold | Montserrat Medium, caps | regular |
| `heiOutfit` | Noto Sans SC Black | Outfit Medium | regular |
| `heiRedHat` | Noto Sans SC Black | Red Hat Display Bold, caps | regular |

The numbers behind it:

- **Latin size.** A Latin face is sized so its ink, top to baseline, is as tall as the serif italic's at that
  step, so a change of face does not change the ladder.
- **Width.** No OFL condensed Song was found, so `TypeRun.wide` scales a run's glyphs and advances
  horizontally (0.72). An outlined piece is not set with it: the stroke would thin sideways.
- **Stroke.** `strokeOf(run)` is twice the outline's area over its length; on pixels a title's stroke is about
  15% of the character height in Black, 13% in Bold, 8% in Regular and 5% in Light.
- **Traditional Chinese.** The Simplified subsets hold GB2312. A face with a Traditional partner
  (`EXTRA` in `face.ts`: Big5 level 1 less GB2312, with kana) loads it only when the page's text has a
  character the base face lacks; `prepareFor` gets the request's inputs for that.
- **Merged outlines.** Ink mass is the area an outline encloses, so a face that draws strokes over strokes
  reads heavy (Noto Sans SC Bold up to 24%) and its optical centre moves 2 to 3 px. The build scripts merge
  the outlines (`scripts/fonts/build_poster_fonts.py`, `build_label_fonts.py`; `scripts/properties/type-faces.ts`).

`verify:type-posters` sets every set on a Simplified and a Traditional title and `verify:picture-posters`
three of them under a picture; both fail a character with no glyph.

A picture that is itself type (the wall of signs) is not set under a lockup. It keeps to a band of the page
(`ToolCanvas.body`, `ToolOutput.inBand`): the lockup, the type-only poster's own, stands on paper on the page's
axis at the head, and the wall starts a section step (48) from the lockup's ink and runs off the other three
page edges. With the photo apart from the wall, the order is lockup, photo, wall, a section step between each
pair, ink to ink. A silhouette made of signs stands in the type area a section step from the lockup. No halo is
drawn: nothing overlaps. `verify:over-posters` measures the step and the bleed on pixels.

The contour map's filled styles (bands, paper sheets) are a sheet of the map, not lines on the ground: a halo
would cut paper holes into the fills. The sheet takes the band's box inside the type area, a section step from
the lockup, down to the far margin.

## Symbols in a line of type

Symbols are drawn by the engine (`src/tools/layout/type/symbols.ts`), not taken from a font, and only the
approved set is drawn: circles (○ ● ◎ ◐ ◯ •), squares (■ □ ◆ ◇ ▪), triangles (▲ △ ▶ ▷ ▼),
stars and crosses (★ ☆ ✦ ✳ ✺ ✕ + ※), line arrows (the eight directions, › ↳ ↔), numbers (① to ⑨, ❶ to ❾),
brackets (「」『』【】〈〉［］（）), separators (· ／ ｜ ～) and ♥ ☺ ✓. Rejected and never drawn: solid arrow
heads, long arrows, », ▬, ◢, ♪. Any other symbol stays the face's own glyph. A new symbol goes through a
sample review before it is added to `SHAPES`.

A symbol is made to the text it stands in: the text's stem as its stroke, a height that is a share of the
text's height by shape (`OPTICAL`), its optical centre on the text's centre line, and its optical edges
where layout counts them. A plus sign is drawn in Latin and figures only; a bar carries padding on both
sides. `npm run verify:properties` (`type-symbols.ts`) holds the set and the shapes.

### Edges and gaps of the interlocked lockup

No line ends at a place of its own, and one stack has one gap:

- A line of the middle level touches both ink edges of the title. Its size sets the width; tracking closes
  only the rest a whole px of size leaves (`REST`, 0.05 em). A line the height cap stops short of the width is
  not a middle line and stays small text, under a quarter of the title (see
  "Tracking of the interlocked lockup").
- Under the title every line stands an item step under the one above it (a Latin line counts from its
  baseline, and the step grows where its descenders would touch). Rows of the title stay a tight step apart.
- Two rows of the title share an edge or stand more than a tight step apart on it. A single piece whose free
  edge ends within a tight step of an edge above it is tracked onto that edge.

### Tracking of the interlocked lockup

Measured as the ink gap between neighbouring characters, in % of the size:

- **The title keeps the face's own fit** (3–9%). Tracking may open a hung piece onto an ink edge; it never
  tightens one, so a lockup that would need negative tracking is dropped.
- **A middle line fills the title's width by its size, never by tracking** (`REST`: tracking closes only the
  rest a whole px of size leaves, at most 0.05 em; height cap A/1.7). A line the cap stops short of the width
  is no middle line: it stays small text and does not fill the width.
- **Small text keeps the face's own fit.** Nothing is tracked unless the layout asks for it.

Gaps between the lines stay on the fixed ladder. In the ten marked reference lockups the gaps come in tiers of
about 3%, 8% and 18% of the title's height; the engine's 8 inside the title and 16 between lines sit on the
middle tier at the title sizes it sets. A rule that put every line on the tightest tier was tried
and withdrawn, as everything read tight: measure the whole distribution of a reference's gaps, not the nearest neighbour.

### Colour

Colour schemes are measured, not derived. Each
reference was clustered in OKLab (k-means, clusters closer than 0.07 merged); the largest area is the ground,
the colour of the type is the ink, a second measured colour is the accent. `referencePalettes`
(`src/tools/image/palettes.ts`) holds thirteen schemes whose ink stands 4.5:1 on the ground and seven display
schemes whose ink stands between 3:1 and 4.5:1 (`ref-rose-cream`, `ref-magenta-black`, `ref-green-yellow`,
`ref-orange-black`, `ref-grey-red`, `ref-grey-blue`; `ref-grey-wine-magenta` takes the reference's small-text
colour as its ink and the title's magenta as its accent). An ink at 3:1 carries large type only: type under
`LARGE_TYPE` (24 px at the 800 px short side) is drawn in `readableInk()`, the same colour mixed toward black
or white until it reads at 4.5:1. One measured scheme (cream ground, pink type, 2.3:1) stays out.

| Family | Schemes |
| --- | --- |
| Lockups: black or near-black ground, off-white or one pale colour | `ref-black-white`, `ref-forest-lemon`, `ref-lemon-black` |
| Posters: a saturated ground, black or white type | `ref-pink-black`, `ref-royal-white`, `ref-green-black`, `ref-violet-white` |
| Posters: black or white ground, one or two full-chroma inks | `ref-black-pink`, `ref-black-yellow-orange`, `ref-white-red`, `ref-cream-blue`, `ref-white-violet-pink` |
| Type groups: light grey ground, near-black type, one colour | `ref-grey-black` |

The accent of an interlocked lockup falls on one role: a piece of the title, or the Latin line, never
both. Review sheets class every pixel to the nearest of ground, ink and accent and report each one's share of
the page, the accent's share of the ink, and both contrast ratios.

## Bleed: the title frame

`layout.titleFrame` (`src/tools/layout/type/bleed.ts`, `npm run verify:bleed-posters`), a type-only interlocked poster.
Bleed is set the way a designer sets it in layout software. The page has one fixed margin.
The title stands in a frame of its own, and the frame is moved, not given a margin of its own: its top, measured to
the ink, snaps to the margin line (no bleed), the paper's edge, or one margin off the paper (`TITLE_FRAMES`), where
the head of the page cuts the title, never more than half of its first row (`CUT_MOST`). There are no cut shares
and no free offsets.

In the references that read as bled no glyph is cut: the title's ink stands 2–6% of the page's
width from each side. So:

- The lockup is solved at the type area's width, never scaled, and its small text is a line under it
  (`InterlockFaces.flat`): a column beside the first row would leave the page margin with it.
- Only the title leaves the page's margins. Every other line stands inside the type area.
- A title of two or three characters is set a character to a row (`InterlockFaces.stack`), each glyph's ink centred on the first row's, in the widest column the page holds, on the page's
  axis; a line under it that fills the column is kept at any height. Everywhere else no character is cut from its
  word.
- The small text the lockup does not take is one 16 px line on the bottom margin, under the lockup's left ink
  edge, a section step or more under the lockup.
- Of the lockups that fit, the tallest are kept (within 15% of the tallest).

`verify:bleed-posters` measures on pixels, for four copies, two ratios and the three places: the
first row's ink top at its place, the cut within half of the row, every line that is not title in the type area,
a long title's ink on both side margins and a stacked title's column on the axis, the foot line's place. It prints
the empty share between lockup and foot line (5–23% on the review copies), which is not gated.

## Rotation: a turned line on a side margin

`layout.turn` with `layout.turnText` (`src/tools/layout/type/turn.ts`, `npm run verify:turn-posters`), a type-only
interlocked poster. Rotation is what a designer does to a text frame in layout software: one fixed angle, a quarter turn,
and the frame snapped to the page's fixed lines. In the references the turned type is small Latin or figures
standing on the page's edge; tilted lettering is drawn, not set, and is not followed.

- One angle: a quarter turn clockwise, so the line reads down the page. Han is never turned: a Han line on its
  side is vertical setting, which the lockup's columns already do.
- The line reads the date and the small text in Latin or figures (`date`), or the Latin name in capitals before
  them (`name`: the name once more). It is small text, 16 px, with the face's own fit.
- The lockup is the type-only poster's own for the text it keeps, run for run: not moved, not scaled.
- The line hangs in a top corner: its outer ink edge on the side margin and its ink top on the top margin; it
  keeps a section step from the lockup's ink, or the poster has no turned line.

`verify:turn-posters` measures on pixels, for four copies, two ratios, both sides and both texts: the line's two
margins (within 2 px), that it is a quarter turn of small text, its distance to the lockup, and that the lockup is
one of the type-only poster's.

The foot (压脚). Small
text in one corner is balanced by small text in the corner diagonally across; it is not large type at the foot of
the page. So the turned line hangs in a top corner and a flat line of its size stands in the bottom corner
diagonally across: ink bottom on the bottom margin, outer ink edge on the far side margin, a section step or more
under the lockup. It reads the small text the lockup can spare (every Han part after the first) and, where the
turned line reads the name, the date. `npm run verify:turn-posters` measures both lines on the pixels.

## A large date at the foot: rejected

The date set at the lockup's second level on the bottom margin failed the sample review, as the Latin subtitle
large at the foot had. It is not in the engine. 压脚 is the balance of small
text across a diagonal (see "Rotation"), never large type at the foot.

## How large a picture looks, and the empty room in it

Every arrangement below with a picture between or among type sizes and places it by its silhouette, never by its box
alone (`fitArt` in `src/tools/layout/type/picture.ts`).

1. Optical size: a subject looks as large as the root of its box's size times the root of its ink's area
   (`opticalSize`), so a dancer with the arms out, who fills a quarter of the box, is set larger than a cup that fills
   half of one. Each arrangement has one optical size (`OPTICAL`), a share of the type area's, and pictures of any shape
   come out with like weight.
2. Negative space: the section step (48) between picture and type is measured from the picture's ink. Type may stand in
   the empty room beside a neck or under an arm, and a picture grows into it. Where there is no room for the
   optical size, the picture is the largest under it that keeps the step from every run.
3. A picture in the middle of an axis stands there by its optical centre, half way between the middle of its box and
   its centre of mass. It moves off by up to a tenth of the type area where that lets it be larger.

The cut-out needs a subject that is large in its photograph. A wide scene whose subject is a few dozen pixels high
is a full-bleed picture: cut out and enlarged, it has a coarse edge and loses the room that made it.

## Four corners

`layout.corners` (picture + lockup, `cornersPoster` in `src/tools/layout/type/picture.ts`). 四角: the title
runs along the paper's edges and the middle is the picture's.

1. The title has exactly four Han characters. They are one size and read top left, top right, bottom left, bottom
   right. Each one's two outer ink edges stand on the two margin lines of its corner.
2. Their ink is a third of the type area wide, or smaller where the picture would be left under 40% of the page's
   height (`CORNERS_PICTURE`).
3. The picture stands in the middle of the type area by its optical centre, at its optical size (`OPTICAL.corners`) or
   the largest under it that keeps a section step (48) from the ink of the characters and the small lines.
4. The subtitle is one 16 px line between the top two characters with its ink top on the top margin; the small text
   and the date are one 16 px line between the bottom two with its ink bottom on the bottom margin. Both stand on
   the axis at the face's own fit and keep a section step from the characters; where they cannot, the page has no
   four-corner poster and the pair is set as usual. So is any other title.

`npm run verify:corner-posters` measures all of it on pixels (8 posters); the property "type corners" holds it over
generated pictures and margins.

## Surround

`layout.surround` (picture + lockup, `surroundPoster` in `src/tools/layout/type/picture.ts`). 全包围: the picture in the middle of the page and type on all four sides, with one reading start at the top
left. It is set as a designer sets it in layout software: text frames against the one fixed page margin.
The blocks of short lines give the page its detail.

1. Top: the title in one row at one size, its ink on the top and left margins, at most 7/12 of the type area wide
   and 12% of the page high (`SURROUND_TITLE`).
2. Bottom: the foot (压脚), one 16 px line of the first part of the small text and the date, its ink on the bottom
   and right margins, diagonally across from the title.
3. Left: the other parts of the small text as one 16 px vertical line with its ink on the left margin.
4. Right: the Latin name turned a quarter clockwise with its ink on the right margin. It grows until it is as long
   as the picture is tall, and its ink is never thicker than the title's ink height over 2.5 (`SURROUND_LATIN`).
   Nothing is tracked.
5. The body's short lines (split at line breaks or `·`, three to a block, six at most) fill the two free corners:
   the first block at the top right, flush right, on the top and right margins; the second at the bottom left, flush
   left, on the bottom and left margins. Lines are a tight step (8) apart, ink to ink, and a block keeps a section
   step from the title or the foot. A first block with no room beside the title goes to the bottom left.
6. The picture stands between the title and the foot, in the middle by its optical centre, at its optical size
   (`OPTICAL.on`) or the largest under it that keeps a section step (48) from every run, and keeps `PICTURE_MIN` of
   the page's height. Both side lines start at the picture's top.

A text with no Latin name or with one part of small text has no four sides: the pair is set as usual.
`npm run verify:surround-posters` measures all of it on pixels (8 posters); the property "type surround" holds it
over generated titles, texts, pages and pictures.

## Half surround

`layout.surround` = `half` (`halfSurroundPoster` in `src/tools/layout/type/picture.ts`). 半包围: the picture in one corner and type in an L along the two other sides, with more air than the
surround. Text frames stand against the one fixed page margin.

1. Top right: the picture, its ink on the top and right margins, at its optical size (`OPTICAL.half`) or the largest
   under it that keeps a section step (48) from all type, and at least `PICTURE_MIN` of the page's height.
2. Bottom left: the title in one row at one size, its ink on the bottom and left margins, at most 8/12 of the type
   area wide and 12% of the page high (`HALF_TITLE`). The Latin name is one line above it, flush left, an item
   step (16) from its baseline to the title's ink, grown to the title's width while its ink is no higher than the
   title's ink height over 2.5. Nothing is tracked.
3. Top left: the parts of the small text after the first and the first block of the body's short lines, 16 px,
   flush left, a tight step (8) apart, their ink on the top and left margins. This is the reading start.
4. Bottom right: the foot (压脚), the first part of the small text and the date, its ink on the bottom and right
   margins, diagonally across from the top left block. The second block of short lines stands a group step (32)
   above it, flush right.

A text with no Latin name, or with nothing for the top left, has no half surround: the pair is set as usual.
`npm run verify:surround-posters` measures it on pixels (8 more posters); the property "type half surround" holds
it over generated titles, texts, pages and pictures.

## On the edge

`layout.surround` = `edge` (`edgePoster` in `src/tools/layout/type/picture.ts`). 贴边: the type is small and stands on the margins, and the picture is the page's one main visual. A picture held
to one corner cell leaves the page without one. The type area is read as three columns by three rows; the type keeps to the top row and
the left column.

1. Bottom right: the picture, its ink on the bottom and right margins, at its optical size (`OPTICAL.edge`) or the
   largest under it that keeps a section step (48) from all type, and at least 30% of the page's height
   (`EDGE_PICTURE_MIN`).
2. Top left: the title in one row at one size, its ink on the top and left margins, at most half the type area
   wide and 8% of the page high (`EDGE_TITLE`). The Latin name is one line under it, flush left, an item step (16)
   below its ink, grown to the title's width while its ink is no higher than the title's ink height over 2.5.
   Nothing is tracked.
3. Top right: the foot line, the first part of the small text and the date, 16 px, its ink on the top and right
   margins, a section step (48) or more from the title.
4. Bottom left: the other parts of the small text and the body's short lines (six at most), 16 px, flush left, a
   tight step (8) apart, their ink on the bottom and left margins, a section step or more from the picture. They
   are the small weight diagonally across from the foot line (压脚).

A text with no Latin name, or with nothing for the bottom left, has no such page: the pair is set as usual.
`npm run verify:surround-posters` measures it on pixels (8 more posters) and, with `--out`, writes each page with
the picture as a grey block (`<id>-blocks.jpg`), the sheet a structure is reviewed on; the property "type edge"
holds it over generated titles, texts, pages and pictures.

## Diagonal

`layout.surround` = `diagonal` (`diagonalPoster` in `src/tools/layout/type/picture.ts`). 对角: the picture and the title face each other across the page and the two other corners each hold
something small. The picture is the main visual (every page must have one); the title is the second weight.
The grid is 12 columns by 15 rows.

1. Top left: the picture, its ink on the top and left margins, at its optical size (`OPTICAL.diagonal`) or the
   largest under it that keeps a section step (48) from all type, at least `PICTURE_MIN` of the page's height.
2. Bottom right: the title in one row at one size, its ink on the bottom and right margins, at most half the type
   area wide and 14% of the page high (`DIAGONAL_TITLE`). The Latin name is one line above it, flush right, an
   item step (16) from its baseline to the title's ink, grown to the title's width while its ink is no higher than
   the title's ink height over 2.5. Nothing is tracked.
3. Top right: the foot line, the first part of the small text and the date, 16 px, on the top and right margins.
4. Bottom left: the other parts of the small text and the body's short lines (six at most), 16 px, flush left, a
   tight step (8) apart, on the bottom and left margins, a section step or more from the title: the small weight
   across from the foot line (压脚).

A text with no Latin name, or with nothing for the bottom left, has no diagonal: the pair is set as usual.
`npm run verify:surround-posters` measures it on pixels (8 more posters); the property "type diagonal" holds it
over generated titles, texts, pages and pictures.

## Curve

`layout.surround` = `curve` (`curvePoster` in `src/tools/layout/type/picture.ts`). 曲线: three or four blocks down the page, left and right in turn, so the eye swings from side to side. The
picture is the main visual.

1. Left, top: the title in one row at one size, its ink on the top and left margins, at most 8/12 of the type area
   wide and 12% of the page high (`CURVE_TITLE`). The Latin name is one line under it, flush left, an item step
   (16) below its ink, grown to the title's width while its ink is no higher than the title's ink height over 2.5.
   Nothing is tracked.
2. Right: the picture, its ink on the right margin and its optical centre in the middle of the page's height, at its
   optical size (`OPTICAL.curve`) or the largest under it that keeps a section step (48) from all type, at least
   `PICTURE_MIN` of the page's height.
3. Left: the other parts of the small text and the body's short lines (four at most, `CURVE_LINES`), 16 px, flush
   left, a tight step (8) apart, a section step over the foot line.
4. Right, bottom: the foot line, the first part of the small text and the date, 16 px, on the bottom and right
   margins (压脚, diagonally across from the title).

A text with no Latin name, or with nothing for the third block, has no curve: the pair is set as usual.
`npm run verify:surround-posters` measures it on pixels; the property "type curve" holds it over
generated titles, texts, pages and pictures.

"Generate" in the layout editor offers all six arrangements with the type round the picture (`AROUND`). It leaves out
an edge, a diagonal or a curve whose picture is not the page's main visual: its optical size is under 42% of the
type area's and its ink under 45% of the page's height (`MAIN_VISUAL`), as with a wide picture on a 9:16 page or the narrow band of a curve on a square.
`npm run verify:surround-posters` measures them at 4:5, 3:4, 1:1 and 9:16.
It sets the running text in the blocks of short lines where no line is wider than 5/12 of the type area; a sentence gets a
frame of its own.

## Type over type

字压字 (`layeredLayouts` in `src/tools/layout/type/layered.ts`): the Han title and the Latin one share a place on the page.
Two scripts and two colours keep them apart, so it takes a Han title and a Latin subtitle; the press does without the
subtitle. "Generate" offers the four kinds on a page without a picture.

- **Cross** 相交: the title stands in one or two columns from the top right corner, the Latin in rows from the bottom left
  one, both in the ink. Only the last character of the longest column meets the Latin: it stands on the baseline of one row. A
  second row on it crosses as plainly (30% of the character's width) or keeps an item step off. What the two share takes a third colour.
- **Cover** 盖住: the title is as wide as the type area at the head of the page, over the top of a column of Latin lines in the back colour.
  The column starts on the left edge of one of the title's characters. No line lies more than 80% under the title.
- **Ground** 垫底: the Latin in capitals, three to five rows of one size from the top margin to the bottom one, in the back
  colour. The title lies over the lower half of a middle row, the last row stays whole, and the small text stands in the
  gaps between rows, never on a letter.
- **Press** 压印: the title in the back colour, and smaller lines in the ink that start 30% of its height up from its
  foot, on the left edge of one of its characters.

The back colour is the accent or the second colour where it leaves the ink 3:1 on it and shows on the ground (1.25:1),
else the ink thinned until the ink on it has 3:1. The crossing takes whichever of the two is furthest from both the ink and the
ground, else the ground's own colour. On a page that is `color`, `opacity` and `textOver` of the text elements, so each
can be changed by hand.

A list of small text as the ground was tried and left out: under a title nobody can read it.

`npm run verify:layered-posters` renders every kind for twelve texts at 4:5, 3:4, 1:1 and 9:16 and checks on pixels that the ink keeps
the margins, that the two texts meet and only where the kind says, that the small text lies on nothing but in the press, and
that at least a third of every line behind is in view. The property is `type-layered.ts`.

## A series

系列 (`generateSeries` in `src/layout-editor/series.ts`, `axis generate … --series`): several pages with one arrangement, so
that they are read as one set. What is shared is what the eye compares from poster to poster: the arrangement, the
faces, the margin and the title's size. Every page is arranged once by itself, the smallest title becomes the most any title may
have (`TypeText.most`), and the pages are arranged again until the sizes are one. Round a picture the subtitle
follows the same rule; in type over type it is as large as its words let it be. Words, picture and palette differ.

An arrangement that one of the pages has no room for is left out for all of them. The arrangements are those with a
fixed place for each part: the six round a picture where every page has one, and the four with type over type where
none has.
