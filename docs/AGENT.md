# Using ATOM63 Tools from an agent

ATOM63 Tools' procedures run from the command line, so an agent can make pictures without the
browser. A picture is described by a **configuration** file (`*.axis.json`); the studio exports the
same format and opens it again, so a person can step in on anything the agent made.

## Setup (once)

```bash
cd atom63-tools && npm install && npm link   # puts `axis` on the PATH
```

MP4 needs ffmpeg (`brew install ffmpeg`). Works can live in any folder.

## The loop

```bash
axis tools                       # procedures: id, name, what it does, input kinds
axis describe contour            # JSON: inputs, parameters (kind, range, options, default), presets, samples
axis new contour --preset lamp-carve --set subject=lamp.jpg --set contour.levels=30 -o lamp.axis.json
axis check lamp.axis.json        # warnings and errors; exit 1 on an error
axis render lamp.axis.json       # writes out/lamp.png (or what `output` asks for)
axis render *.axis.json --svg --png --out renders/
```

`--set id=value` sets a parameter (numbers, `true` / `false`, or an option) or an input (text, or for
an image input a file path, `sample:<id>` or `from:<other>.axis.json`). Paths are typed from your
shell's folder; `axis new` writes them relative to the new file. `axis new` refuses anything it cannot
use, so a written file always means what was asked. `axis render` prints the warnings of every file
it reads (and of the ones it takes pictures `from`) and stops at the first error.

## A poster asked for in one line

A request such as 「满色大字 + 错版 + 电工胶带，题目 夜班，1 张」 is made of names: an idea, a look, fx and deco.

```bash
axis formulas                                  # all the names
axis formulas "满色大字 + 错版，题目 夜班"         # what they mean, how they are built, a page file to start from
axis apply poster.axis.json "错版 + 封膜" -o b.axis.json   # puts fx (paper and print) and films on a page
```

`--json` gives the same as data. The list is `src/formulas/formulas.json`; how to turn a request into a poster is in
`.claude/skills/poster-layout/formulas.md`.

## When someone opens the folder

Someone may open your folder with `npm run studio -- <folder>` (in this repository) to look at and adjust
what you made. Both kinds open there: a page (`axis/2`) in the
layout editor, one tool's picture (`axis/1`) on the tool's page. The studio edits the files in place: a save rewrites the file sparse (only
what differs from the preset and the defaults) in a fixed key order, so its text can change even
when its meaning does not. Read a configuration again before you edit it; never edit from a copy you
read earlier. Photos uploaded there are stored beside the configuration and named as `{ "file" }`,
never inside the file; exports go to `out/<name>.png`, `.svg` or `.mp4`, the same names `axis render` writes.

Before the studio saves over a version it did not write, it keeps that version as `.axis/<name>.axis.json`
beside the file: your last one, untouched. Never write into `.axis/`. `axis diff <file>` says what was changed by hand
since: what moved and by how much, other words, sizes, colours, what was locked, added or taken off (`--json`
for the same as data). Run it before the next version, and say in one sentence what you read in it. Start
from the file, not from your original, and keep what was changed by hand unless you are asked for something else.

## A round of versions

```bash
node bin/axis.mjs generate poster.axis.json --count 6   # poster-1.axis.json … poster-6.axis.json beside it
node bin/axis.mjs inspect poster-*.axis.json            # what to put right before anyone sees them
node bin/axis.mjs verdicts .                            # after a review: yes, no (and why) or not judged, for each
node bin/axis.mjs diff poster-3.axis.json               # after someone worked on it: what changed by hand
```

`axis generate` arranges the page's words and picture as the editor's Generate does: the largest text is the
title, a framed picture is placed with it, locked elements and what `layout` does not name stay where they are.
`--pick n` starts at the n-th arrangement; the last line says how many there are. They differ in arrangement
only: write versions that differ in idea by hand.

With `"style": "dense"` in `layout`, or one `data-chart` on the page, `axis generate` makes dense posters: sixteen skeletons
(a photo as the ground with the words on it, two fields of colour, bands across the paper, the title on plates or filling
the page, the picture standing among the rows, and so on), each in several pairs of faces; the most fitting come first.
`"style": "plain"` keeps a page with a chart to the plain arrangements. Rows can be typed in `layout.rows`, as a Data Chart's
are, and the page then gets a chart of its own. Rows and picture are both optional, and the picture may be a photo, a
cut-out or an illustration; on `9:16` keep the words short.
`"look"` in `layout` lays one thing over every arrangement: `glass` (a pane of ribbed glass from an edge of the page into the picture,
under the small type), `tiles` (the picture's photo as printed tiles over it) or `lines` (construction lines). It goes with both
styles, and is taken off again when the key is. Tiles need a framed picture made from a photo; `--series` leaves the look out.

`layout.meta` is split at ` · ` into facts, the first of them the date set large, and `layout.body` at empty lines into notes,
a short first line being a note's head. No word is left out. The
chart takes the kind, run, fill and face that suit the place. A locked element, a second chart, text of your own beside the
arranged words, a very long body or `--series` brings back the arrangements for a page without rows. `layout.picture` is the main picture; every other framed
graphic becomes a small piece placed in free room. A photo shown whole (`subject-mask` with `mask.view: photo`, or
`photo-print` with `print.area: whole`) is a scene: it fills its place and may run off the paper, as a very large subject does.

`axis generate a.axis.json b.axis.json c.axis.json --series` arranges several pages as one series: for every
arrangement all of them have, `<page>-<arrangement>.axis.json` for each. They share the arrangement, the faces, the margin and one title
size, that of the page with the least room for it; words, picture and palette stay each page's own. Give every page the
same canvas and margin, a title, a Latin subtitle and small text, and a picture to all of them or to none.

On the studio's first page a reviewer marks each version yes or no, and a no can say what it is about: `structure`, `picture`,
`cutout`, `copy` or `paper`. `axis verdicts [folder | file ...]` prints them. Several can be a yes: go on with every one
of them, and do not narrow a round to one version unless you are asked to. A no without a reason says only that; do not guess one.
A verdict holds while the version is changed by hand and ends when you write over the file, so make the next round as new
files and leave the judged ones.

`axis inspect` draws the page and ends with 1 when something is wrong: text off the page, on other text
that it is not told apart from (3:1 between the two, or a `textOver`), past its frame, with characters its face lacks, or under 3:1 on the page's colour. What it lists below that (the
largest element, the text sizes, each element's distance to the edges and to what is nearest) is measured on
the boxes of the ink and is for you to judge. It does not see whether a page is good: look at the PNG too. Both sides of a page with a back are checked.

A page opened on [tools.atom63.io](https://tools.atom63.io) instead cannot see the files beside it. Give it the
photos inside the file: `axis pack page.axis.json -o packed.axis.json`. A page exported there carries its
photos too; `axis unpack page.axis.json` puts them beside the file as `{ "file" }` photos again.

## The format

```json
{
  "format": "axis/1",
  "tool": "contour",
  "preset": "lamp-carve",
  "seed": 7,
  "inputs": { "subject": { "file": "lamp.jpg" }, "peaks": "光" },
  "parameters": { "contour.levels": 30 },
  "timeline": { "seconds": 4, "fps": 30, "tracks": [{ "target": "contour.levels", "keys": [{ "t": 0, "value": 20 }, { "t": 0.5, "value": 40 }] }] },
  "output": { "png": { "scale": 2 }, "svg": true, "video": { "format": "mp4" } }
}
```

- Only `format` and `tool` are required. Missing values come from `preset`, then the tool's defaults;
  keep files sparse and say only what differs.
- Image inputs: `{ "file": "<path relative to this file>" }`, `{ "sample": "<id>" }` (see
  `describe … samples`), or `{ "from": "<other>.axis.json" }`, which renders that configuration and
  uses its picture. A cycle is an error.
- Image inputs also take text keys `<id>.tolerance`, `<id>.choke`, `<id>.defringe` and `<id>.crop`.
- `timeline` keys sit at loop positions `t` from 0 to below 1; `t` at the top level is where a still
  is taken. A track's `target` is a parameter id, `__seed` or `__camera`.
- `output` defaults to a 2x PNG. `video` renders an MP4 of the loop (it needs a track).
- `output.separation` turns on spot separation (riso): absent or `null` is off, `{}` is on with the
  defaults. Fields: `inks` (`{ "ink" | "accent" | "secondary": "palette" | <ink id> }`, default
  `"palette"`), `paper` (`"palette"` or `"#RRGGBB"`), `misregistration` (canvas px, 0–12, default 2),
  `grain` (0–1, default 0.2), `halftone` (`true` = 8 px dots, `{ "cell": 4–24 }`, default off). Ink ids:
  black, blue, medium-blue, federal-blue, aqua, teal, green, hunter-green, fluorescent-pink, bright-red,
  red, orange, fluorescent-orange, yellow, purple, burgundy, flat-gold, light-gray. With it on,
  `<name>.png` is the overprint preview and each palette role the picture uses adds
  `<name>.plate-<role>.png` (black on white). Plates are clean; only the preview has misregistration and
  grain. A picture that places a photo is gradient-mapped to the palette first. An MP4 is the preview,
  with no plates.
- `canvas` picks one of the tool's ratios: `axis describe <tool>` lists them under `ratios`
  (4:5 1600×2000, 3:4 1600×2134, 1:1 1600×1600, 16:9 2844×1600, 9:16 1600×2844), and
  `axis new <tool> --canvas 16:9` writes it. Absent means the tool's default (`describe … canvas`).
- Wrong values are warnings and fall back to the preset or default; a wrong `format`, `tool` or
  `preset`, or a `canvas` the tool does not offer, is an error.

## Pages: several pictures and text on one grid

A page file has `"format": "axis/2"`. It lists elements from back to front: pictures the procedures draw
(on a clear ground, in the page's palette), flat shapes and text. Each stands in a frame on the page's grid.
`axis check` and `axis render` take it like any other file (PNG, SVG and MP4), and
`axis describe page` prints the palettes, faces, ranges and grid defaults.

```json
{
  "format": "axis/2",
  "canvas": "4:5",
  "palette": "studio-white",
  "elements": [
    { "id": "lamp", "tool": "photo-glyph", "preset": "lamp-tone", "frame": { "columns": [1, 8], "rows": [4, 15] }, "anchor": "end" },
    { "id": "title", "text": "一盏灯\n的重量", "face": "hanSongLight", "size": 330, "vertical": true, "frame": { "columns": [7, 12], "rows": [1, 10] } }
  ],
  "overrides": { "lamp": { "rotate": -4 } },
  "timeline": {
    "seconds": 4, "fps": 30, "ease": "smooth",
    "tracks": [{ "target": "title.position", "keys": [{ "t": 0, "value": [0, 96] }, { "t": 0.2, "value": [0, 0] }, { "t": 0.8, "value": [0, 0] }] }]
  }
}
```

- `grid`: `columns` (12), `rows` (as many as make square cells: 15 on 4:5), `margin` (96, all four sides) and
  `gutter` (32), in canvas px. `axis render <page> --grid` draws it over the picture with its numbers.
- `frame`: the first and last column and row, counted from 1. To leave the grid (a bleed), give
  `{ "x", "y", "w", "h" }` in canvas px instead. `align` places what does not fill the frame along the line
  and `anchor` across it: `start`, `center` or `end`.
- A picture takes the fields of an `axis/1` file except `timeline` and `output`. Its ink, not its canvas, meets
  the frame: `fit` is `contain` (default) or `cover`, which cuts off what runs past. Without a frame its canvas
  covers the page, margins included. A `palette.preset` in its `parameters` keeps it in its own palette. It
  carries no type, caption or grain.
- Text takes `face`, `size` (px), `color` (a palette role), `leading`, `tracking` (thousandths of an em),
  `vertical`, `outline` and `textOver`, the colour that text in front of it takes on its letters, as on a shape. `axis describe page` lists the faces; the picked poster faces are named in
  `src/tools/layout/face.ts` (`PICKED_LATIN`, `PICKED_HAN`). `bebas` and `bartle` have capitals only, and `qiji`
  writes many Simplified characters in their old form (点 as 點). It wraps at the frame, between words. Text that does not fit is drawn whole, with a warning that
  says by how much; a word that has to be cut is named too.
- A shape has `shape`, a list of parts drawn back to front: `{ "d" }` (SVG path data in canvas px), `fill` (a palette
  role or `#rrggbb`; default `ink`), `stroke` with its `width` (12), `round` ends, `evenodd` holes. Without a frame it
  stands where its paths are, and may run off the page; in a frame it takes `fit`: `contain` (default), `cover` or
  `stretch`. Put it before the text it is the ground of. `textOver` names the colour text in front of it takes where it
  lies on the shape, cut at the shape's edge, still or moving; a shape between the two hides it there. So a title can
  run off a ball: `{ "id": "ball", "shape": [{ "d": "M428 1056A704 704 0 1 1 1836 1056A704 704 0 1 1 428 1056Z" }], "textOver": "background" }`.
  Keep small text wholly on or off a shape: an edge through it cannot be read.
- `photos` is written by `axis pack` and by the site's export, not by hand: photos as data URLs by file name. A
  `{ "file" }` is looked for there first, then beside the page.
- `overrides`, by element id, holds what was set by hand: `frame`, `rotate`, `opacity`, `hidden`, `locked`.
- `timeline` makes the page a loop: `seconds`, `fps`, one `ease` for everything on it (`smooth`, `in`, `out`, each also
  harder or softer: `quad-in-out`, `expo-out`, `sine-in`; `linear`, `bounce`, `spring`, `step`; an opacity never swings
  back) and `tracks`. A track's `target` is `<element id>.position`, `.scale`, `.rotate` or `.opacity`, `fold.amount`, `light.sweep` or `effects.<effect>.amount`;
  inside a picture `<element id>.parameters.<parameter id>` (its numbers, not its choices) or `<element id>.seed`;
  or `<text id>.letters`, how much of a text has come in piece by piece, 0 none to 1 all. Beside its keys that track says
  how the text comes (`in`, where the value goes up) and leaves (`out`, where it goes down):
  `{ "move": "rise", "by": "char", "order": "start", "stagger": 0.3 }`. `move` is `rise` (out of its own line), `stretch`,
  `turn`, `pop`, `slide` (whole lines from off the page), `spread`, `scatter`, `type`, `fade`, `lift` (fades while it rises a little), `blur` or `scramble` (other characters until it settles); `by` is `char`, `word` or
  `line`; `order` is `start`, `end`, `center` or `random`; `stagger` is how far one piece is when the next starts, 0 all
  together to 1 one after another. What is left out goes as the move usually does. Six ways cover most pages: `rise` by `line` at 0.15 (the masked slide), `lift`, `blur`, `pop`, `type` and `scramble` as they are. Every piece follows the page's `ease`.
  `<shape id>.corners` pulls a flat shape by the corners of its box, to lean, stretch or narrow it. Its values are four
  `[x, y]` pairs, clockwise from the top left: how far each corner is from where it rests, in widths and heights of the
  box, -20 to 20. `[[0,0],[0,0],[0,0],[0,0]]` is the shape as drawn, `[[0,1],[0,1],[0,0],[0,0]]` closes it onto its
  foot, so a shadow grows from there, and `[[0.4,0],[0.4,0],[0,0],[0,0]]` leans it. One key keeps it pulled. Shapes that
  move apart have to be elements of their own.
  A track's keys are `{ "t", "value" }`, `t` from 0 to below 1. After the last key the loop eases back to the first, so
  things that rest need two equal keys. The layout is where an element rests: a position is `[x, y]` canvas px from
  there and a scale a multiple of its size there, about the frame's centre. `t` beside it names the moment a still
  shows (default 0). `axis render <page> --mp4` writes the loop, 1080 px on the short side; `"output": { "video": { "format": "mp4" } }`
  asks for it in the file.
- `output.separation` splits the page into one plate for each colour of its palette, with the fields it has in an
  `axis/1` file. Every picture is then drawn in the page's palette, its own one too, and photos are mapped to it. The
  plates (`<name>.plate-<role>.png`) are of the flat page; `effects`, `paper`, `finish` and `fold` lie over the preview only. The
  SVG stays the unseparated page.
- `effects` go over the finished page, always in this order: `bulge` (the page swells over a ball: `amount` 0 to 1 is the strength of all of it, `radius` px,
  its middle `x` and `y` as shares of the page; `shake` 0 to 1 jolts it `shakes` times like a laughing belly, then `breath` 0 to 1
  swells it once more; type, pictures, dots and finishes bend together), `ripple` (`amount` px, `length` px between waves, `angle`,
  `waves` that pass in one loop), `chromatic` (`amount` px, `angle`, `follow` 0 to 1: the share
  of the split that is there only while the bulge moves), `halftone` (`amount` 0 to 1, `cell` px between dots,
  `angle`) and `grain` (`amount` 0 to 1, `size` px). One that is named is on, `{}` with its defaults; `axis describe page`
  prints them and the ranges. They are pixels: the PNG and the MP4 have them, the SVG does not. The ripple, the grain
  and a bulge with `shake` or `breath` move by themselves, so a page with one of them renders to MP4 without a track. The strength of any
  effect that is on can also be keyed: `{ "target": "effects.bulge.amount", "keys": [{ "t": 0, "value": 0 }, { "t": 0.3, "value": 1 }] }`. Halftone breaks up type smaller than
  a few dots, so keep `cell` small where there is small text.
- `paper` is the sheet the page is printed on, drawn over the effects: `{ "kind", "amount", "seed" }`. `kind` is
  `riso` (one drum, an unprinted edge, specks), `xuan` (long fibres, ink that bleeds), `map` (folded in twelve, worn at
  the folds), `newsprint` (thin, the back shows through), `copier` (hard black toner, colours are lost), `cotton` (type
  pressed in, a deckle edge), `paste` (on a wall: wrinkles, a torn corner), `screen` (a black plate off register),
  `board` (recycled grey board with bits in it), `laid` (the fine lines of the mould), `corrugated` (a cardboard box: the
  flutes show, white is brown), `form` (green-barred printout, holes down both sides), `gold` (xuan paper with gold leaf, dyed
  in the page's ground), `pearl` (satin with mica in it), `black` (black card: a black or plain light
  ground is the bare card and dark ink prints light, a coloured ground is printed on it), or one that replaces the page's colours: `thermal` (a till receipt: black dots, faded), `carbon` (a blue carbon copy) and `blueprint` (white on blue).
  `amount` (0 to 2, default 1) is how worn it is; another `seed` is another sheet. The page keeps its palette: a light
  ground becomes the sheet, any other is printed on it. Choose one that fits what the page is about. It lies still in a
  video, and like the effects it is not in the SVG.
- `finish` is what the printer adds after the ink. Any element takes one, `"finish": { "kind", … }`:
  `foil` (hot foil: `tint`, `relief`), `holo` (holographic foil: `tint`, `pattern`, `relief`), `ink` (metallic ink: `tint`), `uv` (spot
  varnish, clear, over the ink: `relief` 0 to 1 is how thick it stands), `emboss` (blind: the sheet is shaped and the
  element's own ink is not printed: `relief`) or `white` (white ink under it, so a metallic board does not show through). `relief` is -1 to 1:
  below 0 pressed in, above 0 raised. `tint` is `gold`, `silver`, `rose`, `red`, `blue` or `black`; `pattern` is `rainbow`, `pillars`, `shards`, `cats-eye`,
  `sand` or `lens`. The page itself takes a `finish` for the whole sheet: `board` (metallic board under the print: `tint`), `holo-board`
  (`tint`, `pattern`) or `holo-film` (over the print: `pattern`). The kind is enough; the rest has defaults. For varnish on nothing, give a shape or a
  text the colour of the ground. `light`, -1 to 1 (default 0), is where the light stands; key `light.sweep` on the timeline to move it, for example
  `{ "target": "light.sweep", "keys": [{ "t": 0, "value": -1 }, { "t": 0.5, "value": 1 }] }`. One or two finishes are plenty for a page, and
  small text reads badly in foil. Pixels again: the SVG has the plain ink. A finish on an element with `"side": "back"` shows
  where the back does; the finish of the whole sheet is on its front only. A sheet that lies on the page has its own `finish` and `light`, which stand still.
- A photo is printed like the sheet by the `photo-print` tool: `{ "id", "tool": "photo-print", "inputs": { "subject": … } }`. Its `print.method` is `paper` by default, the way
  the page's own paper is printed (`newsprint` without a paper), or any paper's kind. `blueprint`, `black`,
  `thermal` and `carbon` count on what that paper does to ink, so on another paper the photo can look like a negative. `print.area` prints the `whole` photo or its `subject` alone. Three ways belong to no paper:
  `duotone` (the ink with grain, a whole photo tinted by the palette's accent or secondary colour, a subject alone going through that colour from the ground to the ink; one ink alone where neither has a hue of its own and a light between the two), `stipple` (thrown grains of one size, `print.cell`) and `spiral` (one line wound from the middle of the picture's weight, thicker where the photo takes more ink; `print.cell` sets how far apart its turns are. It needs a photo with strong lights and darks, and `print.cell` well below 1 in a small frame). `print.move` drags the photo as
  if the camera moved, with any method: `still` (default), `across`, `down`, `rising` or `falling`.
- `wear` is what handling did to the sheet, after the paper: `{ "dirt", "wear", "sheen", "seed" }`, each of the first two 0
  to 2 (default 1), `sheen` 0 to 1. `{}` is a used sheet with the defaults: it was folded in six
  or eight, so ink cracked along the folds, crumpled, rubbed at the edges and stained. Another `seed` folds it otherwise. `film` is a clear plastic over the whole page, drawn last: `{ "kind", "amount", "shine", "seed" }` with `kind`
  `crumpled`, `sleeve`, `pulled` or `scuffed`. The page under it keeps its size; never shrink a page to show a film.
  Its light can cross small text, so look at the PNG and try another `seed`. Neither is in the SVG.
- `acrylic` on a shape makes it a piece of plexiglass over the finished page: `{ "id", "shape": [{ "d", "fill" }], "frame", "acrylic": { "kind" } }`. Any shape, any number of
  them, over a part of the page or all of it. What is before it in `elements` shows through; what comes after it is printed on its face and stays sharp, so put the type
  that has to be read there. `kind` is `clear`, `frosted`, `leaning` (frosted, one edge on the page, so the blur grows towards the other), `tinted`,
  `scratched` or `handled` (fingerprints) and sets where the numbers start: `frost` 0 to 1, `gap` 0 to 2 (how far it stands off the page: frost blurs what is far and leaves
  what it touches), `tint` 0 to 1 (how much of the shape's first `fill` is in it; two dyed sheets multiply where they cross), `thick`, `scratches`, `prints` and `shine`
  0 to 2, `touch` (`none`, `top`, `right`, `bottom`, `left`: the edge a leaning sheet stands on) and `seed`. Scratches and fingerprints show on dark or coloured
  ground and hardly on white, as in life. It takes the page's `light`, and it moves, turns and scales on the timeline like any shape. It lies over everything else, film
  and folds too, so what is printed on it has no `finish`. It is not for the back of a page or a folded sheet, and the SVG has a translucent shape instead.
- Rings of type that push outward are the `type-rings` tool. Key `<id>.parameters.rings.push` from any value to a whole number more, with its last key on the last frame at the end value, and the loop has no seam.
- Words that turn round a cone are the `type-cone` tool: a space starts the next tier, up to eight. Key `<id>.parameters.cone.turn` by a whole number with a `linear` curve; the tiers ease by themselves.
- A word on the arms of a snowflake is the `type-flake` tool. Key `<id>.parameters.flake.turn` by 3 (or 6, 9, 12) with a `linear` curve: the faces come round again after three turns.
- Information with a structure is the `data-chart` tool: type the rows in `inputs.rows`, one to a line, two spaces between
  columns, `*` in front of the row that stands out and `#` in front of a line of headings. `chart.kind` is `table`, `timeline` (the first column
  is a time, `19:30`, or a span, `19:30-21:00`; dates such as `3月5日`, `Mar 5` or `2026-03-05`, years and plain numbers work too; a row without one stands under the scale), `bars` (the first number after the name is measured, from 0; `0:58.2` counts as a time, `1.2万` as 12,000), `lanes` (a number, a name, then the rest) or
  `grid` (one cell a row). `chart.run` is `across`, `down` or, for a table, `parted` (the words at the two sides, the middle left to a picture that stands
  on the lines), `start` or `end` (the words in that half, the lines running on through the other, behind a picture), `chart.fill` `open`, `solid`, `mono` (the ink alone, on a panel) or `reversed` (the paper's colour, on a photo or a dark panel), `chart.line` the line in canvas px,
  `chart.face` `sans`, `narrow`, `wide`, `mono` or `serif`. Type is as large as the `frame` lets it be, so give it one and
  change its proportion to change the type. Lines and bars are to scale, so type real numbers. Small type is about half as large as the names, so look at the PNG
  when the rows are long. Key `<id>.parameters.chart.grow` from 0 to 1 to draw it row by row.
- A page filled with a pattern is the `pattern-ground` tool, put first in `elements`: `pattern.kind` is `stripes`, `braid`, `rings`, `parts` or
  `strata`. Its `word` is drawn by the pattern alone, so keep it to a few large letters; leave it empty for a plain ground.
  Small type on it needs a flat area under it. Key `<id>.parameters.pattern.shift` by a whole number with a `linear` curve for a loop.
- `type-void` sets its `word` round an empty shape, half of the words above it and half below; one word alone is set twice, and a half with only
  one or two letters repeats them. Three to six letters a half read best. The empty shape is a place for small type; `voidX` and `voidY` in the
  stats say where its middle is. Key `<id>.parameters.void.orbit` by a whole number for a loop.
- `merged-outline` sets its `word` as a large sticker: a space starts a row, `merge.bands` × `merge.width` is how far the colour reaches past the
  letters, `merge.shapes` puts small shapes round them (`none` for the word alone). Key `<id>.parameters.merge.push` in the same way for a loop.
- A title drawn as lettering is the `lettering` tool: `words` in Chinese (a space starts the next row; all rows come out one width) and a `latin` line under
  them with a short `tag` at its end; both may be empty. `lettering.style` is the hand. In `full`, `rake` (leans far), `boot` (wide, legs step out),
  `octa` (corners cut off) and `dash` (heavy italic) the strokes grow until one slit is left between them; `block` and `soft` (round corners) are
  lighter and easier to read. Two to four characters look best, four of them as two rows. In `block` and `soft` the densest character sets the
  weight of the whole word. Put it on a page large, as the title, and set no other display type beside it. Look at the PNG for characters that are hard to read.
  One `lettering.surprise` is enough for a word. Key `<id>.parameters.lettering.lean`, `lettering.step` or `lettering.amount` to move it.
- Tape, stickers, small objects and an overlay sheet are pictures by tools (`tape`, `sticker`, `object`, `overlay-sheet`) that lie on the finished
  page: put them last in `elements`, with a frame in canvas px and a `rotate` in `overrides`. They move, turn and scale on
  the timeline like any element, and they are in the SVG. A tape is cut to its frame (about 104 px wide on a 1600 px page,
  as long as you like). An `overlay-sheet` shows what is under it softened, and with `sheet.follow` (the default) its empty
  fields take the page's own words in another layout; write `title`, `latin`, `list` (two spaces split a row into two
  columns), `note` and `mark` for words of its own, related to the poster's but not the same.
- A hand-drawn picture is the `drawing` tool: `drawing.kind` picks one of 36 (`axis describe drawing` lists them) in its own colours, with no shadow. The files are 900 px long, so past
  about two thirds of a 1600 px page the edges get soft. A page reads better with drawings from one family (torn paper, oil pastel, ink, felt pen, paint).
- A `cut-card` is a card cut into a shape that carries the layout: put very large type first, the card over it, then the
  small type on the card, in a colour that reads on it. Whatever is under the card shows through in one pale colour (dark on a light card),
  so keep that type large. `card.shape` is `free`, blocks of unequal width with narrow cuts and slits, another shape
  for every `seed`, or one of `stairs`, `step`, `flag`, `comb` and `bite`; `card.stock` and `card.color` are what it is made of. It is cut to its frame: centre it, with
  one margin on all four sides (the page less 96 px a side). Hang the small type from its cuts, wholly on the card:
  `axis inspect` does not know where the card's edge is, so look at the PNG.
- A `ribbed-glass` refracts whatever lies under it: put the photo and the large type first, the glass over part of them, then
  the small type, which must stay readable, on top. `glass.kind` is `reeds`, `steps`, `waves` or `blocks`; `glass.rib` is in page px.
  Leave a part of the title outside the glass, or nobody can read it. The refraction is an SVG displacement filter, so another
  SVG reader than a browser may show the page unbent.
- `photo-tiles` cuts a photo into square tiles: give it a frame of whole tiles (a square frame with `"canvas": "1:1"`), and a
  subject that still reads in pieces. `tiles.cut` is `even`, `uneven` (cells of unequal
  width and height) or `repeat` (the whole photo again in every cell, for a crowd). `tiles.change` is the share of tiles that show a detail, a negative or a flat colour.
- `construction` has no picture of its own: it draws lines from the boxes of the page's other elements, the largest
  `lines.count` of them. Frame it to the whole page. A line stops short of small type (up to 100 px) and goes on
  behind it; count only the large elements, or small ones get lines along their own edges.
  Numbers are real (page px or degrees) and are left out where they would lie on an element.
- `"overprint": true` on any element prints it in ink that lets through what is under it: a blue cat over an orange word
  makes a third, darker colour where they meet, as in two-colour offset. Where the palette's ink is
  paler than its ground the colours add as light instead. It needs two clear colours, neither near black; the paler one
  goes underneath. A white accent on a coloured ground disappears: printed ink cannot be paler than its paper. Not for small text over a picture.
- `fold` pleats the page as one thin sheet, after the paper and its wear: `{ "lines": [{ "at", "depth" }], "amount", "thickness", "ground" }`.
  Write the page as the open sheet. `at` is a fold in canvas px from the top; the strip of `depth` px under it turns back,
  and as much again lies beneath the panel above, so a closed fold hides `2 × depth` px from `at` down. Up to four lines,
  each at least 40 deep, starting where the last pleat ends. `amount` is 0 open to 1 closed (default 1), `thickness` 0.1
  to 0.7 (thinner shows more of what is folded in), `ground` the `#RRGGBB` it lies on. An element with `"split": true` is
  cut at the fold through its frame and its lower part printed below the pleat, so a headline is whole only when closed;
  put a date or a time inside the pleat to show through it. To film it, key `fold.amount` on the timeline, for example
  `{ "target": "fold.amount", "keys": [{ "t": 0, "value": 1 }, { "t": 0.5, "value": 0 }] }`. The SVG is the open sheet.
- `"side": "back"` on an element prints it on the back of the sheet. Place it as it reads once the sheet is turned over
  top to bottom: it shows through a fold, grey and the right way up where a strip is turned back, and is hidden on an
  open sheet. It stands still in a loop. The folds lie there as they do on the turned sheet, so `split` cuts it where the turned pleat closes. `"mono": true` leaves the colours of the paper, the dirt and the ink out of a folded page: black on white.
- `sheets` holds folded sheets that lie on the page, by name, each a page of its own with `canvas`, `palette`, `grid`,
  `elements`, `overrides`, `paper`, `finish`, `light`, `wear`, `fold` and `mono`. An element `{ "id", "sheet": "<name>", "flip", "frame" }`
  lays one down: closed as far as its `fold.amount`, whole inside the frame (so a sheet that lies open needs a taller frame to keep its size), and with `"flip": true` turned over, back
  up. One sheet can lie there twice, front and back. Turn it with `overrides.<id>.rotate`; tape, stickers and `film`
  belong to the page. `ground` in a sheet's `fold` is not drawn, as the page shows around it. The SVG holds the sheets
  as pictures. A middle panel is seen from one side at a time, so keep large type to one side of it. `#/layout?sample=sheets`
  is an example.
- `layout` is the recipe the layout editor's "Generate" works from: `title`, `subtitle`, `meta`, `body`, the
  `picture` it places, the `style` (`plain` or `dense`), the `look` (`glass`, `tiles` or `lines`), the `rows` of a dense poster, the `pick` it is at and the text elements it `made`. It draws nothing: the elements hold the
  result, so leave it out of a page written by hand. `axis generate` reads it too.

For which frames to choose, see the `poster-layout` skill (`.claude/skills/poster-layout/SKILL.md`): 24 compositions
as grid frames, the layout rules and example pages to copy.

## Variants and batches

A variant is another file. For a batch, write several configurations that differ in `seed` or one
parameter, then render them all at once: `axis render batch-*.axis.json`.

Outputs go to `out/` beside each configuration, named after it (`lamp.axis.json` → `out/lamp.png`),
and a new render replaces them.
