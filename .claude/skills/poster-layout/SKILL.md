---
name: poster-layout
description: Lay out a poster or a page of type and pictures in ATOM63 Tools - pick a composition, set the grid, rank the text, make variants, check the result. Use when asked to make, vary or critique a poster layout (排版, 版式, 海报, 构图, 抄版式, 变版), when asked for dense mode, dense layout or dense fx (dense 排法, 高密度海报, 纸面效果, 叠加), for a one-line request that names a formula (公式: 拆开看 X, 假装是 X, A 当 B, 满色大字, 错版, 烫金, 胶带, 封膜, fx, deco), to copy the layout of a reference, or when changing the layout engine in src/tools/layout.
---

# Poster layout

A layout is decided in this order: where the blocks stand, then the grid that holds them, then type, then
colour. The output is a page file (`axis/2`, format in `docs/AGENT.md`), whose frames are grid columns and rows,
so a composition can be written, rendered and moved without guessing pixels.

- [formulas.md](./formulas.md): short names for ideas, looks, fx and deco. **When a request names one, or reads like
  「点子 + 视觉 + fx + deco，题目 XX，N 张」, start with `axis formulas "<the request>"`.**
- [compositions.md](./compositions.md): 24 compositions in seven families, with grid frames to start from.
- [copy.json](./copy.json): 12 sets of invented poster copy for tests, each with dates, hours, place, facts and a programme.
- [font-pairs.md](./font-pairs.md): the font pairs a review kept and dropped, by face name. Pick from it before you pair faces yourself.
- [looks.md](./looks.md): three looks taken apart (experimental grid, two-ink offset print, ribbed glass) and the tools that make them.
- [examples/](./examples): one page file per family. Copy one and change it.
- [shapes/](./shapes): twelve type-led posters: a flat shape, the type on it and a paper, in one page file each. The nearest
  thing here to a finished level, so look at two of them before you start.
- [dense-mode.md](./dense-mode.md): **dense mode**, for a poster rich in content, with a structure made by its picture. Read it when
  the user asks for it by name, and for a one-line request read with `formulas.md`. [place.mjs](./place.mjs) places its many texts by their ink, and
  [dense-fx.md](./dense-fx.md) stacks paper, print, pieces, finish, wear and film ("dense fx"); [dense-finishes.md](./dense-finishes.md) has the finishing modes that go with it (copy, foil, carton, stickers, tape, plastic …).
- [check-type.mjs](./check-type.mjs): finds small text that a shape's edge cuts or crowds, and type that vanishes into a shape.

## How far to trust a rule

Every rule here carries where it comes from. When two disagree, the higher one wins.

1. **Reviewed**: it passed a review of rendered samples. Binding. The full set is in `docs/LAYOUT_OPTICAL.md`.
2. **Ref**: read or measured in published layout guides and posters. Few samples: a starting point, not a law.
3. **Ours**: a pattern drawn from the references and not reviewed yet. Say so when you rely on it.

## Steps

Start before the layout: find the idea and write the words with [ideas-and-copy.md](./ideas-and-copy.md) (Ref). Say in one
sentence what the subject does, try whether the title can act it out, and only then look for a picture.

### 1. Rank the content

Write the texts down in the order a reader should meet them, before choosing any size. An event poster ranks
as: subject, date, place, programme, body text (Ref). Most pages need three levels, and never more than five (Ours).

Judge a layout on real content. Placeholder copy (a vague title, one date) and worn-out sample pictures make every
layout look weak (Reviewed). Without copy from the user, take a set from `copy.json`, and use a different one for
each poster. Good test copy is particular: a short title, a list worth setting large, one odd fact. A list can be the
picture: five heights of five hills need no photo (Ours).

Cut text before shrinking it. Whitespace comes from leaving things out (Ref).

### 2. Pick a composition

Ask what relation the picture and the title have, then take the family:

| The content | Family | Start from |
| --- | --- | --- |
| One picture and one title, both matter | Split 切分 | `split-top-bottom` |
| One upright or symmetric subject | Axis 轴线 | `axis-cross` |
| A strong centre, and a title of a few characters | Edges 四边 | `edges-corners` |
| Two things in tension, or a movement | Path 路径 | `path-diagonal` |
| No picture, or many of a kind | Group 成组 | `group-scatter` |
| One quiet subject, or one picture that says it all | Density 密度 | `density-whitespace` |

**With no picture to work from, draw one large flat shape** (Ref, 40 of 55 covers): the subject reduced to one silhouette
or movement, as in `shapes/`. See step 5b.

When unsure take Split: it is the most basic (Ref). Path and large whitespace are the hard ones (Ref),
so use them only when the subject asks for them. For options, vary the family, not the details:
three options are three families.

### 3. Set the grid

- Start from the page default: 12 columns, square cells (15 rows on 4:5), margin 96, gutter 32 px on the 1600 px page.
- The margin is **one fixed number** for the page. No element gets a margin of its own (Reviewed).
- Change the grid only for a reason in the content. The posters measured have 14 to 16 rows and anywhere from
  4 to 27 columns (Ref): rows carry the rhythm, columns only have to reach the edges you align to.
- The engine takes 1 to 24 columns and 1 to 48 rows.

### 4. Block it out before setting type

Make the block plan 色块图: only position, size and level, no content (Ref). In a page file that is each
element's `frame` and nothing else. Check the plan with these questions:

- Do the blocks share few lines? Count the different left edges, and merge any two that are nearly the same.
- Is the first level clearly the largest block?
- Is small text in a corner answered by small text in the opposite corner? See 压脚 below.
- Is the empty space in one or two large pieces, not spread evenly?

### 5. Set the content

- **Title**: one size for the whole title (Reviewed). Never leave one character cut from its word (Reviewed). The
  exceptions are the title frame bleed and a four-corner title, which breaks it by nature.
- **Tracking**: none, unless it is asked for. A line fills a width by growing, never by spacing its letters (Reviewed).
- **Sizes**: title, second title, one middle line, small text; the table under "Page structure" in `ideas-and-copy.md` has
  the numbers. The usual failure is a big title, then nothing until 44 px (Ref).
- **Dates**: write a span as `3.6 到 4.24`, not with the dash that `copy.json` keeps (Ours).
- **Latin subtitle**: on a page of type alone it stays with the title (Reviewed: set large on the foot, away from the
  title, it failed). When one large shape joins the two, it is a second title, at about 0.65 of the first title's height,
  and may stand at the other end (the `shapes/` set).
- **Small text** does not have to fill a width (Reviewed).
- **No decorative rules** (lines, frames). Size and whitespace make the hierarchy (Reviewed).
- **Information row** between two large blocks: 2 to 4 short groups of small text on the same column lines
  (Ref).
- **Fewer faces** (Ref): one Han face and one Latin face are enough; [font-pairs.md](./font-pairs.md) lists the pairs kept.
- Size of a Han line in a frame: frame width ÷ number of characters, then rounded down.
- Rows a block of small text needs (44 px, leading 1.4): 1 line 1 row, 2 or 3 lines 2 rows, 4 or 5 lines 3 rows. At 84 px, 1.22:
  1 line 1 row, 2 lines 2 rows, 3 lines 3 rows.

**Corner balance 压脚** (Reviewed). Small text in one corner is balanced by small text in the opposite corner:
with a line at the top left, the bottom right may need one too. It is about small text answering small text across the
page. It does not mean large type at the foot. Place the first small text, look at the corner across from it, and if
that corner is empty and the page tips, move or split the information (date, place, hours) so that a part stands there.
Do not invent text to fill a corner.

The form that passed review: a small line turned 90° in a top corner, and a flat line of the same size in
the bottom corner across from it.

**Rejected in review.** Do not propose these again without a new idea:

- the dates set large at the foot of the page;
- the title block and its information row repeated down the page, the last one cut by the edge.

### 5b. The shape

One flat shape (or a counted set of them, when the number is the idea: `pebbles`) carries the idea, runs off the page and passes under or between the two titles (Ref, "Page structure").

1. Set all the text on the grid first, in a normal page file.
2. `node .claude/skills/poster-layout/check-type.mjs --lines` prints where the columns and rows fall. Write the shape as an
   element before the text it lies under: `{ "id": "ball", "shape": [{ "d": "M…Z", "fill": "ink" }], "textOver": "background" }`,
   path data in page px, straight edges on those lines, palette roles for colours. `textOver` is the colour type takes
   where it lies on the shape. All keys are in `docs/AGENT.md`; the editor opens these pages and takes shapes from an SVG.
3. `node .claude/skills/poster-layout/check-type.mjs a.axis.json` reports the sizes, overlapping texts, small text that a
   shape's edge cuts or crowds, type that vanishes into a shape of its own colour, and how much of the page is empty (31% is
   the covers' median; past 60% look again). `--boxes` prints where each text's ink stands.

- An edge may cut a title, never small or middle text: move the text or the shape until it is wholly on one side (Ours).
- Text inside the shape keeps 32 px from its edges; a shape's edge lies in the gutter beside the text's column (Ours).
- Where the shape has a place for a fact, put the fact there: a floor name on each step, a word in each leg (Ours).
- Keep the silhouette plain enough to name at thumbnail size, with one detail at most (Ours). Build it from circles, arcs and
  straight cuts, exaggerate the one part only this thing has (the heron's beak, the vessel's legs), and look at it alone at
  120 px wide before setting type on it.
- The shape need not be a thing: a movement (`swimmer`), a count (`cloth`) or a measurement (`ridges`) works as well.

### 6. Colour last

Lay out in one ink on one ground (Ref). If it does not work in black and white, colour will not fix it.
Then pick a palette from `axis describe page`; the `ref-*` ones are measured from
references, the others are ours and fine too. Where a palette's accent differs from its ink, use the accent for one role
only. In a series give each poster its own palette: `grep palette shapes/*.axis.json` shows the ones used.

### 7. Pictures and paper

Type alone reads thin. A finished poster also needs treated pictures and treated paper (Reviewed). A poster with one
large flat shape can do without a picture, never without paper.

- **Let the content choose the paper** (Ours): a walk gets a folded map, a dyeing show gets xuan paper, a show in an old
  office block gets a photocopy. A page file names it as
  `"paper": { "kind": "riso" }` (kinds in `docs/AGENT.md`). `copier` turns every colour to black.
- **Print the picture the way the sheet is printed** (Ours): one-colour halftone for a risograph, hard contrast for a
  photocopy, flat separations for a screen print. A clean photo on worn paper looks pasted on.
- **Let the picture place the text** (Ours): a name beside each stone, a floor number on each step, a height on each
  ridge. Text that sits where the picture tells it to needs no box of its own.
- **Calm the picture under small text** (Ours): make the ink solid there, or clear it. Where a title crosses from dark to
  light, knock it out on the dark side and print it on the light side.
- **Size a cut-out by how large it looks** (Reviewed), not by its box, and let type use the empty room of its silhouette
  (docs/LAYOUT_OPTICAL.md, "How large a picture looks"). Cut out only a subject that is large in its photo; a wide scene
  with a small subject runs full bleed.
- **Test pictures**: `pictures/` holds twelve, each written for the set of the same id in `copy.json`
  (`manifest.json` lists sizes and prompts). `dancer`, `heron` and `pebbles` work as cutouts; `koi` needs `subject.tolerance` 4, or the white fish loses pieces; `clay-hands` works only as a whole photo.
- **A picture to cut out needs a ground clearly apart from the subject in colour, and the whole subject inside the frame**
  (Reviewed). Any other picture stays a whole rectangular photo.
- **Hold back** (Ours): the smallest text must stay readable, and a flood of ink has straight edges.

### 8. Render, look, measure

```bash
axis check poster.axis.json           # must print no warning: text taller than its frame, a cut word
axis render poster.axis.json --grid   # the page with its columns and rows drawn over it
axis render poster.axis.json
npx atom63 spacing out/poster.png --scale 4   # a default 2x PNG: page units of 800 px
```

On a page with a shape run `check-type.mjs` too (step 5b). `atom63 spacing` reads a wide shape as ink: for the gaps between
texts measure a copy without the shape, or read `--boxes`. Measure before adding a paper, whose texture is ink to it too.

The bold Han text face `hanTextBold` has no digits: write the number in Han characters, or set it in `hanText`.

Without `axis` on the PATH use `node bin/axis.mjs`. If no browser is found, set `PW_CHROMIUM`.

Open the picture and look at it. A clean `check` only means that the text fits. Then go through this list:

1. Squint: is the reading order the ranking of step 1?
2. Neighbouring ink stands 8 (tight), 16 (item), 32 (group) or 48 (section) apart at 800 px, within 2 px (Reviewed). Closer things
   belong together. `atom63 spacing` also reports the large empty areas as off the ladder; those are fine.
3. Edges align ink to ink, not box to box. A Latin line aligns by its baseline, with descenders hanging (Reviewed).
   Large Han type overshoots the top of its frame: `"anchor": "center"` brings its ink back to the margin.
4. No glyph touches the picture unless it clearly overlaps it. Nearly touching reads as a mistake.
5. Left and right balance; head and foot both carry weight; small text in a corner has its answer across the page (Reviewed).
6. The page as a whole: type and picture first, then the two of them on the paper (Reviewed).

## Copying a layout from a reference (抄版式)

Keep the grid and the block plan; replace all the content (Ref):

1. Pick the reference. The grid may come from one and the arrangement of the text from another (Ref).
2. Draw its grid: find the smallest unit that the edges share, and count columns and rows on an enlarged crop.
3. Turn it into a block plan, coloured by level.
4. Put the reference away. Place your own blocks on the same grid.
5. Set your content. Small departures from the blocks are fine (Ref).
6. Add your own colour and details last.

Never carry over the reference's picture, wording, logo or lettering.
Ask why the structure fits its subject: a four-part grid can stand for a book's four themes. If the reason
does not hold for your content, choose another reference.

## Making variants (变版)

Move blocks by whole grid units, never by eye (Ours):

| Wanted | Keep | Change |
| --- | --- | --- |
| The same series | Unit, block sizes, faces | Position: shift the group by whole columns or rows |
| The same mood, another poster | Block plan's idea, faces | The unit too, for example quarters to thirds |
| A real alternative | Content and ranking | The composition family |

In a page file a variant is another file that differs in a few `frame` values.

## Which way to make it

- **A page file** (`axis/2`) for a named composition, a copied layout or a variant.
- **The layout engine** (`layout.solver` on a tool) for a type lockup that is solved on ink. Reviewed layouts:
  `interlock`, `stepped`, `justified`, `column`, `columns`, `vertical`, `foot`, and with a picture `picture`, `behind`, `crop`.
  `docs/LAYOUT_OPTICAL.md` says what each one is for.

When you change the engine, a composition here is a proposal: build it, verify it on pixels, and have
rendered samples reviewed. Then update this skill: turn the rule's source into Reviewed, or delete the rule.
