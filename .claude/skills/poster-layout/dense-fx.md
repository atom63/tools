# Dense fx: the surface as densely built as the layout

"Dense layout" ([dense-mode.md](./dense-mode.md)) arranges the information. "Dense fx" builds the object it is printed on.
Each can be asked for alone, or both together: "dense layout + dense fx, subject X, nine posters". Asked for dense fx alone, keep
the layout that is there and change only the surface.

The test (Ours): at thumbnail size the poster reads as a photographed object, not as a flat page with a tint; at full size every
fact still reads.

## The stack

Use five or six layers. Each has one job; choose it from the subject, bottom to top.

| Layer | Key | Choose | Strength on a dense page |
| --- | --- | --- | --- |
| 1 Paper | `paper` | What it would really be printed on: `map`, `riso`, `paste`, `screen`, `laid`, `corrugated`, `black` | 0.8 to 1.2 |
| 2 Print | `effects` | `grain` always; `chromatic` or `halftone` where the ink is flat and bold | grain 0.2 to 0.25, chromatic 2 to 4, halftone up to 0.12 |
| 3 Pieces | elements `sticker`, `tape`, `object` | Two or three kinds: the picture as a cut-out sticker or on torn paper, tape under a row, one badge | They carry words or hold something |
| 4 Finish | `finish` on one or two texts, `light` | `foil` or `holo` on the title or the date, `relief` 0.3 to 0.35 | `light` 0.1 to 0.2 |
| 5 Wear | `wear` | Always, for the folds and stains that tie the pieces to the paper | dirt 0.6 to 1 (0.3 to 0.4 under small light text on a dark ground), wear 0 to 0.07 |
| 6 Film | `film` | `crumpled` on bright flat ink, `scuffed` on dark or old paper, `sleeve` on a document | crumpled 0.3 to 0.55, scuffed 0.45 to 1, sleeve 0.45 |

One layer leads and can be seen across a room, nearly always the finish on the title; the others support it.

```json
{
  "paper": { "kind": "screen", "amount": 1.1, "seed": 3 },
  "effects": { "halftone": { "amount": 0.12, "cell": 5, "angle": 45 }, "grain": { "amount": 0.25, "size": 2.5 } },
  "wear": { "dirt": 0.9, "wear": 0.06, "seed": 3 },
  "film": { "kind": "crumpled", "amount": 0.45, "shine": 0.5, "seed": 6 },
  "light": 0.1
}
```

## Rules

- **Pieces do a job.** A strip of tape is the line a text is written on, a badge says something new, a tag has words on it. An
  empty piece is decoration: leave it out.
- **Order in `elements`:** torn paper, picture, tape, then the texts on them; badges and pins last.
- **Keep pieces off the facts.** Torn paper is drawn into its whole square frame and hides rows beside the picture; look at the
  render, not at the frame.
- **Small text pays for each layer.** Under 40 px it stands only paper, grain, stains and light film together. With a fifth or
  sixth layer keep `wear.wear` under 0.07, and drop `halftone` first when a line breaks up.
- **Change the seeds** of `wear` and `film` until no fold or streak runs through a date, a time or an address.
- **Vary the set:** another paper, lead and piece on each poster.

## Drawn lettering and dark grounds

Seen on nine posters with drawn titles.

- Silver foil on a dark ground: `relief` about 0.15. At 0.45 the bevel's shades fall to the ground's tone and characters break up.
- `holo` at 0.4 and `uv` at 0.4 to 0.75 stay readable on lettering.
- Small light text on a dark ground: `wear.dirt` 0.3 to 0.4 with `wear.wear` 0. More dirt speckles it.
- A `cutout` sticker is fitted by its subject's box: size its frame from the picture's ink, or a set of stickers comes out at
  different scales.

## Never together

- `halftone` with small dark type on a mid-tone ground.
- Two films, or `overlay-sheet` with a film.
- `copier` or `blueprint` paper with foil, holo or coloured stickers: these papers take the colour away.
- `corrugated` paper with torn kraft or torn white paper: the board's colour covers them and they vanish.
- Foil on more than two texts: nothing leads any more.

## Fx and deco

Every name below is in `src/formulas/formulas.json`; how a request with them is read: [formulas.md](./formulas.md). A request can name one side. Fx is the paper and the print themselves; deco is what lies on top. "Dense fx" means both stacked.

- **Fx:** copy, street, pocket, blueprint, carton, misprint, signal, foil, and holo, varnish, emboss below.
- **Deco:** sealed, shrink, sleeve, scuffed, die-cut, dots, masking, electric, specimen, torn, and card, receipt, tracing below.

| Name | How | Watch |
| --- | --- | --- |
| **holo** 镭射 | `axis apply`: the title in `holo`, `pattern` `pillars` | A short, heavy title only |
| **varnish** 过油 | `axis apply`: `uv` on the title | The title keeps its own colour |
| **emboss** 击凸 | `axis apply`: `emboss` on the title, `cotton` paper | The title loses its colour: something else must lead |
| **card** 卡纸 | A `cut-card` element, stock `smooth`, `card.clear` 0.5, under a list set in the ground's colour | Keep the rows clear of the cuts |
| **receipt** 小票 | An `object` `receipt` with the list set on it, and a `binder-clip` on top | It is narrow: one short column at about 44 px |
| **tracing** 描图纸 | An `overlay-sheet` over the picture with words of its own, `sheet.follow` false, turned a few degrees | Over the picture, not the list |

## Recipes

[dense-finishes.md](./dense-finishes.md) has eighteen named modes. Each is one lead with one or two light layers, for when a quiet
surface is asked for, and a starting point here: take a mode and fill in the layers of the stack it lacks.
