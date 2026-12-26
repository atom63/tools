# Property tests from past bug fixes

`npm run verify:properties` (`scripts/verify-properties.ts`, properties in `scripts/properties/`) turns past
bug fixes into properties over generated inputs with [fast-check](https://fast-check.dev). A fix's own test
pinned the case that showed the bug; the property states the rule the fix restored and checks it on
generated palettes, masks, grids, layout problems, tool settings and request sequences.

Each property names the fix it guards and was checked to **fail on the code before that fix** (the fix
reverted on today's code, or, where the code was rewritten since, the property run on a worktree of the
commit before the fix). A `(companion)` property holds before its fix too: it generalises the example checks
that fix added.

```bash
npm run verify:properties                 # every property (about 1.5 min; CI `layout` job, check:all)
npm run verify:properties -- layout       # only those whose file or name holds the words
FC_RUNS=5 npm run verify:properties       # five times the runs (worth a run before a release; the micrographics faces bug is caught about 1 run in 3)
FC_SEED=123 npm run verify:properties     # replay a failure with the seed it printed
```

A new bug fix adds its property here when a generator can reach the bug: write the rule the fix restores
(not the fixed case), take the oracle from the rule rather than from the code under test, and check that the
property fails with the fix reverted before committing.

## Covered

| Fix | Property (`scripts/properties/`) | Checked before the fix |
| --- | --- | --- |
| gradient map ends ordered by luminance | `gradient-map.ts`: the darker of ink and background takes the shadows, any palette | fails (`#000000` / `#000001`) |
| gradient map root tag past quoted `>` | `gradient-map.ts`: any art is wrapped whole inside its root, attributes holding `>` and quotes | fails (`d0=">"`) |
| grid swap seams | `photo-slice.ts`: cells are whole-pixel squares tiling the span; two companions (exact permutation at every stop, Protect never re-pairs; Shift only adds swaps) | fails; companions hold |
| grid clips at exact bounds; photo under gliding cells | `photo-slice.ts` render: clips are whole-pixel cells, blanks match them exactly, never on the photo ground, at slider stops and mid-glide | both fail |
| ripple Spread | `contour.ts`: every Spread step moves the rings at any level count; ripples never carry a summit, labels or contour interval, image or not | both fail |
| fixed plate offsets | `separation.ts`: a plate's misregistration does not depend on the other plates in the frame | fails |
| separation tints | `separation.ts`: a tint lies on the paper→ink line within one level, any ink including zero channels | fails (`#000000` on `#000002`) |
| Sign Wall flicker | `sign-wall.ts`: Skew and the seed glide before the push keep every board's colour and glyphs | fails on a worktree before the fix (Skew 0 → 0.05) |
| micrographics faces | `history.ts`: in a fresh process, every tool draws each request the same after later requests loaded their faces | fails in about one scenario in three per run; `FC_RUNS=5` runs five per tool |
| shared photo box | `layout-solver.ts`: no two layouts in a set share a photo box; each differs as a whole or in its title shape | fails |
| title before body | `layout-solver.ts`: the body never starts above the head nor beside it on the left | fails |
| four hard rules | `layout-solver.ts`: the cover crop keeps the subject with 10% room, body ≤ 30 ems, two gutters stacked / one beside, meta on a margin line (each rule reverted separately) | all four fail |
| Sample review (a `g` against `21:00`) | `type-ladder.ts`: small text beside a bottom Latin subtitle stands on the subtitle's baseline, not on its descenders | fails |
| Sample review: titles set in several sizes | `type-interlock.ts`: every piece of an interlocked lockup's title is one size, and a title longer than three characters has no single-character piece | fails |
| Sample review: titles off balance left to right | `type-interlock.ts`: the title's centre of ink mass stays within 12% of the lockup's width from the lockup's centre line | fails |
| Sample review: gaps set from a Latin line's descenders read 26 to 28 and 60 px for steps of 16 and 48 | `type-interlock.ts`: what stands over or under a Latin line is a whole step from its baseline with the descenders clear, and no two facing inks stand off the ladder | fails |
| Sample review: a main title outlined whole | `type-interlock.ts`: the main title of an interlocked lockup is never outlined whole; an outline is one piece of several | fails |
| Ten reference lockups marked by hand: 2 to 6 lines stand between the title (A) and A/4, the engine set none | `type-interlock.ts`: the best lockup of a copy with a phrase and a date carries at least two lines at the middle level and stands at most 62% of the page high | fails (`INTERLOCK_MIDDLE=0`) |
| The same ten lockups: in eight the small blocks stand in the title's notches, the engine stacked full rows | `type-interlock.ts`: small text set in a notch stands an item step from the row beside it and stays inside the title's ink | new behaviour (no notch text before) |
| Colour measured on the references: some set the Latin line in the second colour, the engine only tinted a title piece | `type-interlock.ts`: the accent of a lockup falls on one role, a title piece or the Latin line, and both are generated | fails |
| Sample review: middle lines stopped by the height cap ended 37 to 224 px short of the title's edge, the date stood a group step under lines an item step apart | `type-interlock.ts`: every line of the middle level touches both ink edges of the title, and the lines under the title stand one step apart | fails |
| Sample review: a hung title piece was tracked tighter than the face (−5 px, strokes touching) to meet an edge; small text tracked 6% em and the small date 12% em, and middle lines spread up to 1 em, all withdrawn | `type-interlock.ts`: a title's tracking never tightens, small text keeps the face's own fit, and no line is spread over the title's width | fails |
| Display schemes from the references were let in with an ink at 3:1 to 4.5:1; small text must not inherit it | `type-interlock.ts`: small type is drawn in an ink that reads at 4.5:1 on any ground, large type keeps the ink | new rule |
| Sample review of the faces: titles drawn as overlapping strokes read up to 24% heavy, optical centre 2 to 3 px off | `type-faces.ts`: no point of a title character lies inside two contours wound the same way | fails |
| Picked faces: one mapped 365 characters to blanks and accents to a box, 凌东齐伋体 had no comma | `type-faces.ts`: every picked Chinese typeface draws both scripts, their marks and Latin with ink | fails |
| Tool check: CAFÉ lost its É in the Chinese faces and in five tools, and no face had € or ł | `type-faces.ts`: every face draws accents, the letters of Polish or Turkish and a euro sign | fails |
| Tool check: `Mon 12` with one space left Data Chart without a bar, `3/14` was read as 3 to 14, and one time lay on its side beside upright ones | `data-chart.ts`: `Mon 12` is read as two columns are, words alone are set as a table, `3/14` is a day, the numbers of upright lanes all stand or none does | fails |
| Tool check: a long sentence in Data Chart stayed on one line, and all the type of the chart shrank with it | `data-chart.ts`: long sentences are broken into lines and stay readable, with every character and none over the frame | fails |
| Independent review: a broken `1 200` was measured as 1, and the lines of a long amount ran over the next row | `data-chart.ts`: a bar is as long as the number said in a long sentence, and the lines of its amount stay in their row | fails |
| The symbols a line of type may carry are an approved set (48 of 58), a plus sign does not stand with Chinese; circled digits vanished when a moved path lost the separators between its numbers | `type-symbols.ts`: only the approved symbols are drawn and the rejected ones are not, a plus sign is drawn in Latin and figures only, every drawn symbol is a finite shape clear of the text before it and no taller than the text allows, a closing bracket is its opening one's size | fails |
| Cut posters: small text thinner than a 2 px cell was missed, a cropped picture stood 43 px from the date for a step of 48 | `type-cut.ts`: every inked px of small text stands in an inked cell of the lockup | fails |
| Type on a full-bleed picture: the first placement of a lockup on the contour map covered its summit | `type-over.ts`: the lockup hangs on the top or bottom of the type area and leaves the rest to the picture's body, its ink box grown by the halo never holds a kept cell, and the places come on the axis first, then calmest first | new rule, nothing before |
| Sample review: lockups on a full-bleed picture were solved at the type area's width (middle lines tracked to 0.9 em, 88% of the page wide) | `type-over.ts`: the lockup is one of the type-only poster's own, no wider than 62% of the short side | fails |
| The wall of signs and the contour map's filled styles stood behind a poster title with a ground outline: the full-bleed arrangement skipped a picture with no line field | `type-over.ts`: a wall of signs or a filled sheet of the contour map keeps to a band of the page and the lockup stands on paper, a section step from it | fails (solver 5: the old poster structure) |
| New arrangement `layout.titleFrame` (no earlier bug: bleed as the place of the title frame against one fixed margin, short titles a character to a row) | `type-over.ts`: the title frame sets the first row on the margin line, the paper edge or one margin off the paper, cuts at most half of it, keeps every other line in the type area and the foot line on the bottom margin, and stacks only a title of two or three characters | new rule, nothing before |
| New arrangement `layout.turn` (no earlier bug; rotation) | `type-over.ts`: a turned line holds no Han, hangs a quarter turn in a top corner on the side and top margins, a section step clear of the lockup, a flat line balances it in the bottom corner diagonally across, and the lockup is the type-only poster's own, unmoved | new rule, nothing before |
| New arrangement `layout.corners` (no earlier bug; four corners) | `type-over.ts`: a title of four characters stands one to a corner with its outer ink edges on the margin lines, the picture in the middle a section step from their ink, the small lines on the head and foot margins | new rule, nothing before |
| New arrangement `layout.surround` (no earlier bug; surround) | `type-over.ts`: the title on the top and left margins, the foot on the bottom and right, a vertical line on the left and the turned Latin on the right no longer than the picture, short lines in the two free corners, the picture a section step from all of them, and no run tracked | new rule, nothing before |
| New arrangement `layout.surround` = `half` (no earlier bug; half surround) | `type-over.ts`: the picture on the top and right margins, the title on the bottom and left margins with the Latin name above it, the notes on the top and left margins, the foot on the bottom and right margins with the credits a group step above, the picture a section step from every run, nothing tracked | new rule, nothing before |
| New arrangement `layout.surround` = `edge` (no earlier bug; on the edge) | `type-over.ts`: the picture on the bottom and right margins as the main visual, the title on the top and left margins with the Latin name an item step under it, the foot line on the top and right margins, the notes on the bottom and left margins, no type in the middle cell, nothing tracked | new rule, nothing before |
| New arrangement `layout.surround` = `diagonal` (no earlier bug; diagonal) | `type-over.ts`: the picture on the top and left margins as the main visual, the title on the bottom and right margins with the Latin name above it, the foot line on the top and right margins, the notes on the bottom and left margins, the picture a section step from every run, nothing tracked | new rule, nothing before |
| New arrangement `layout.surround` = `curve` (no earlier bug; curve) | `type-over.ts`: four blocks left and right in turn: the title on the top and left margins with the Latin name an item step under it, the picture on the right margin, the notes on the left margin a section step over the foot line, the foot line on the bottom and right margins, nothing tracked | new rule, nothing before |
| Sample review: a picture was sized and placed by its box, so a slim subject looked small beside a broad one and empty room in the silhouette stayed unused | `type-over.ts`: round a picture, every run is a section step from its ink, not its box, it looks no larger than its arrangement's optical size, and one that is smaller has no room to grow | the box |
| Property run: "Generate" set a sentence of running text as one long line among the short lines round a picture, 16 px under the small text | `layout-generate.ts`: every arrangement keeps the running text clear of the other type; the counterexample is pinned | the block of short lines |
| New arrangements, type over type (no earlier bug) | `type-layered.ts`: every word set once, the title one size, all inside the margins, nothing tracked, what lies behind first and marked | new rule, nothing before |
| cut-out halo | `mask.ts`: no shown pixel of a synthetic cut-out carries more than 75% backdrop, photos 120–1300 px | fails (pure backdrop) |
| backdrop pockets | `mask.ts`: windows of backdrop under the old 0.4% floor inside a lattice are cut out, the bars kept | fails |
| automatic tolerance eats a pale subject (white koi on white) | `mask.ts`: a disc with a saturated core, a cream body 8–16 Lab units from the backdrop and a soft rim keeps 95% of its cream pixels at the automatic tolerance | fails (the cream body is cut) |
| wavy edges, white specks and missing parts on the sample photos | `mask.ts`: every sample but the scenes shows its prepared cut-out (area within 1%, silhouette within 4 px), its mask on the grid of the analysis image, unless a tolerance is set | fails |
| Pages of seven tools opened in white and black, not in the colours of their tile | `tool-pages.ts`: a page opened from a tool is in the palette of the picture that opened it, for every preset | fails (`tape`, `sticker`, …) |
| Overlay Sheet opened as an empty sheet | `tool-pages.ts`: a page opened from a tool that sets the page's words has words to show | fails |
| Tiles carried a line of caption that the page left out, so Micrographics opened in another arrangement | `tool-pages.ts`: neither a tile nor the page opened from it has a caption | fails |
| With the glass chosen, a picked photo was laid over the glass as a cut-out | `tool-pages.ts`: a photo picked with a tool chosen goes to the tool, or to the picture it shows under it | fails |
| Emoji and Arabic vanished from a picture without a word | `tool-pages.ts`: a character no face has is named, however often the picture is drawn, and nothing else is | new code |
| Hairlines of the ground between the strips of a page shown small | `photo-slice.ts`: strips that did not move apart are one, each runs on under the next, and behind them on a photo lies the photo | fails |
| A photo that is nearly all white came out as solid ink | `photo-print.ts`: such a photo prints nearly nothing, by five methods | fails (100% ink) |
| photos printed as negatives on papers that turn the ink (the ten papers) | `photo-print.ts`: a receipt and a carbon copy take ink where the photo is dark, a black card and a blueprint where it is light, any palette | fails (`thermal` on a dark ground) |
| photos a page file carries (no past bug) | `page-photos.ts`: a page packed and unpacked elsewhere names the same bytes and writes over nothing; a carried photo's name never leaves the folder or makes anything but a photo file | the name rule fails without it (`.bashrc`) |
| `axis diff` (no past bug) | `page-diff.ts`: the same page has no change; one element moved, resized in type, added, taken off or reordered is named once and alone, moved by the studio or in the file; one key deep in a timeline is named by its track and time | new code |

### Written with the code

The layout editor's frames and document (`layout-frames.ts`) had no bug to guard: these properties came with it. Every
gesture stays on whole columns and rows, a move keeps the size, a stretch keeps the opposite edges, what two fingers hold
stays under them, an element moved in the list of layers lands at its place without changing the others' order, a frame that left the
grid snaps back to the same cells, any run of edits leaves a page that opens without a complaint and undoes fully, and
what is given up with a tool's cross leaves the steps before it.

"Generate" (`layout-generate.ts`) likewise: over generated words, pictures, margins and locks, every arrangement opens
without a complaint, sets its type whole and inside the margins, keeps clear of what stays, leaves locked elements as
they were and comes out the same when asked again. While it was written it found a Chinese subtitle refused because the
engine sets a subtitle in a Latin face; such a subtitle now goes with the small text. A second property holds the dense
posters, asked for by name or made because the page has rows: every word and picture is there, and no type stands on other type
or on the rows. While it was written it found a third note left out without a word, a title down the side broken in two, and two
lines of a title on each other where one has letters that reach higher. Another says what rows may be drawn as: bars only for
amounts of one unit, after three days, one week and one month were drawn as 3, 1 and 1. Another
lays a look (glass, tiles, lines) over an arrangement: one of it, small type above it, and nothing left once it is taken off. A third holds a
series: the pages share one arrangement, its faces and one title size, and each keeps its own words and palette.

Old files with type (`typed-config.ts`): over every tool, size, palette and generated words, a file that lays type over
its picture opens as a page without a complaint, with the picture as one element, every word kept and each inside its
frame. While it was written it found a two-character title set taller than its frame.

The page timeline (`page-motion.ts`) too: a timeline is written as it was read, a key set with its button is taken off with it, and meets every key on its frame, what
moves between the same two keys is equally far along at every frame (the project's motion rule), elements entering in
turn take equally long and all rest at once at every length, and a hand on a moving property sets a key without touching
the layout, also when it sets several at once.

Text that comes and goes by the letter (`page-letters.ts`): every piece starts away and ends in place in its turn, and the
styles of both ways survive the file and a hand on either.

A photo printed as if the camera moved (`photo-print.ts`): a cut-out leaves a trail along its angle and none beside it,
and what stood behind it in the photo never shows in the trail; however thin it is, its dark and
its light parts stay apart.

A shape pulled by its corners (`page-corners.ts`): every point of it lies where its place between the corners says, it
opens from an edge and closes onto one and rests as it was in between, and an element whose entrance is changed or taken
away stays where that entrance took it.

The page timeline read as moves (`page-segments.ts`) too: tracks written back from their segments move exactly as before,
a segment goes where it is put within its room without touching another element, any two presets read back as those and
move as their curve says, and each curve starts at 0, ends at 1 and never takes a fade back.

Movement as a phone sets it (`phone-motion.ts`) too: what comes in with one tap is in its place at the frame the page rests on, a way in or
out is the one chosen, an end of a travel is where the hand put it while the other stays, and a page that is stopped has nothing out of sight.

What changes inside a picture (`page-inner.ts`) too: its tracks are written as they were read and met on their keys, never
leave what the tool takes, never change the still picture, and go along with a copy, a deletion or a change of tool; every
tool with a number has one press that sets it moving, from the picture as it is.

The kept pages (`kept-pages.ts`) too: writing, deleting or refusing one page leaves every other as it was, and the one page
of before is moved once and never lost.

The editor's controls (`layout-controls.ts`) too: every face belongs to one typeface and a change of typeface keeps the
nearest weight, a sum typed in a number field is worked out as written, and a value on its steps stays inside its ends.

Type Rings (`type-rings.ts`): a whole push is the same picture, nothing jumps where the loop closes, and one press moves it by
whole rings from any push. Type Cone (`type-cone.ts`): a whole turn is the same picture, and every word is back in its place before
the loop closes. Type Flake (`type-flake.ts`): three turns on it is the same picture, a turn ends as the next begins, and every
arm has another face after a change. In every face of the two a mark is a mere stroke and a letter with arms is not.

Playing (`play-ahead.ts`): a picture that draws slower than the loop plays is shown in even steps from the first round,
no frame is asked for twice, and none outside the stretch that is played.

Sticker (`sticker.ts`): a long line is broken between words where that sets it larger, and no character is lost.
The shadows of the pieces have room in their masks, and only a plain shape is filtered: Safari's engine cuts a masked
group to its shapes and mixes colours another way inside a filter.

Data Chart (`data-chart.ts`): no type runs out of the frame whatever the rows, bars and time bars are
to scale, and spans of time side by side never overlap; a parted table keeps its middle clear, and one in one half the
other half.
Pattern Ground (`pattern-ground.ts`): shifted by whole numbers it is the same picture, it moves
in between, and in a braid, rings or parts a word shares no colour with the ground round it. Merged
Outline (`merged-outline.ts`): pushed by whole numbers it is the same picture, every letter is drawn and stays on the page, and
one band more is one more to see. Type Void (`type-void.ts`): a whole orbit is the same picture, every letter is drawn inside the
margin and none reaches into the empty shape.

Overlay Sheet (`overlay-sheet.ts`): at every height the rows can be read, no text lies over another, a long
line is not made smaller by the layout for low sheets, and another preset brings its own words.

The picture an image element is given (`svg-image.ts`): every outline used again is written out in its place and order.

The page effects (`page-effects.ts`): whatever a file asks for, the shader gets numbers in range, the page reads back what
it holds, and the ripple closes its loop. The paper in the same module: numbers in range, a light sheet on every palette,
and no movement. The fold in the same module: only lines that fit the sheet are kept, a closed page is shorter by exactly
what its pleats hide, the halves of a cut element meet, and a press on the page lands on the sheet.

Folded sheets (`page-sheets.ts`): whatever is edited inside one, only that sheet changes and the page still reads, an edit
that changes nothing is no step back, what is new lands on the side in view, and a sheet goes with the last element that
lays it down. A sheet that folds and opens keeps its size and its top edge wherever and however turned it lies, and one that
nothing can fold lies open inside its frame.

The flat shapes (`page-shapes.ts`): path data reads and writes back the same and stays in its box, a circle of arcs is
round, no file puts markup in the picture, a drawing lands where its transforms put it, and text turns colour on exactly
the shapes behind it that ask.

### Found by the properties

- **Defringe band just over the analysis size.** The halo property failed on `main`: a photo a little larger than
  640 px (641–1279 px, analysis scale 1–2) kept a rim of nearly pure backdrop (up to 97% at 643 px), because the
  defringe band was 3 px while the resampled edge sat up to 4 px inside the mask. The band is now at least scale
  2's (5 px) for any resampled photo (`src/tools/mask/defringe.ts`); the bundled samples (scale 2.3) and so every
  determinism fixture are unchanged.
- **Defringe band just under twice the analysis size.** The same property failed again on `main` at
  1251 px: 85% backdrop on a high-contrast diagonal edge. The flood stops about three analysis pixels short of
  such an edge, which is about six full-size pixels at scale 1.95, while `ceil(scale × 2.5)` kept the band at 5 px
  for every scale up to 2; the worst share climbed with the scale towards 2 and dropped at 2.02, where the band
  becomes 6. The floor for resampled photos is now 6 px, so scales 1 to 2.4 (the bundled samples included) get
  6; fixtures are unchanged. The case is pinned in `RIM_CASES`, so it runs on every seed (`holds` takes
  `examples`).
- A soft diagonal edge on a large photo still keeps up to about 70% backdrop in its outermost pixel (the band
  fades out before the blend ends). The halo bound is 75% so it catches a rim coming back, not this remainder.

## Not turned into properties here

| Fix | Why |
| --- | --- |
| render pool lanes | The render pool's scheduling is model-checked exhaustively in the "find implicit invariants" work (`verify-invariants`). |
| playhead wall clock, ratio settles on tool switch, demo camera | Timeline, config boundary and camera invariants belong to the same invariants work; the recorder now lives in `evertake` (`verify:demo-camera`). |
| overtaken renders, canvas Photo Glyph | React hooks timed against a worker; `verify:tool-ui` and `verify:render-worker` cover them in Chromium. |
| Type Layout small-title fallback | The code was retired; the layout layer now solves a problem normalised to 1600 px, so a thumbnail solves the same problem by construction. |
| UI and workspace messages | Layout and copy in the browser; the browser verifiers cover them. |
| 16:9 micrographics closed, a speed change | A product decision and a speed change, not a behaviour with a rule. |
