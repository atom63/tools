# Finishing modes for a dense poster

Named combinations of paper, wear, film, tape, print finish and effects that keep the small text of a dense poster readable.
Use one with [dense-mode.md](./dense-mode.md): "dense mode, carton". Each was rendered on at least two dense posters. The
numbers are the point: most of these layers work at half the strength that looks right on a poster with a title alone (Ours).

Choose by what the page is, not by looks. When no mode is asked for, take the one whose object the subject would really be
printed on, and give every poster of a set another.

| Mode | What it is | Fits | Not for |
| --- | --- | --- | --- |
| **copy** 复印 | A photocopy taped to a door | Diaries, notices, brush and line drawings, black type | Pages whose colour carries a fact: every colour turns black |
| **sealed** 封膜 | Print under crumpled film | Few, bold, packed lines; food, goods | Fine lists: a crease of light crosses them |
| **foil** 烫金 | Flat ink, one raised line of foil | A short, heavy title; music, night, celebration | Thin faces, and any line under 150 px |
| **street** 街头 | Pasted on a wall, worn, dotted | Gigs, large flat grounds | Accent text under 30 px on a mid-tone ground |
| **pocket** 口袋 | A folded sheet carried about | Routes, time lines, classes, letters | Text that stands on the middle folds |
| **blueprint** 蓝图 | White on blue | Plates with leaders, sections, plans, scores | Pages that need two colours apart |
| **carton** 纸箱 | Printed on a box | A white or cream page, dark type, one strong colour | Pale colours; a dark ground hides the board |
| **misprint** 错版 | Plates a little off register | Bold flat colour, comic drawings | Serif text under 34 px |
| **signal** 信号 | A bad screen at night | Black grounds, bright type | Pale grounds: it only looks dirty |

## Page keys

Merge these into the page file. `seed` moves the folds, creases and stains: when one runs through small text, try another.

```json
{
  "copy": { "paper": { "kind": "copier", "amount": 1 }, "effects": { "grain": { "amount": 0.2, "size": 2.5 } } },
  "sealed": { "paper": { "kind": "riso", "amount": 0.8 }, "film": { "kind": "crumpled", "amount": 0.5, "shine": 0.5, "seed": 4 } },
  "foil": { "light": 0.15 },
  "street": {
    "paper": { "kind": "paste", "amount": 1.1, "seed": 2 }, "wear": { "dirt": 0.6, "wear": 0.08, "seed": 3 },
    "effects": { "halftone": { "amount": 0.18, "cell": 5, "angle": 45 } }
  },
  "pocket": { "paper": { "kind": "map", "amount": 0.6, "seed": 4 }, "wear": { "dirt": 0.5, "wear": 0, "seed": 2 } },
  "blueprint": { "paper": { "kind": "blueprint", "amount": 0.9 } },
  "carton": { "paper": { "kind": "corrugated", "amount": 0.9 } },
  "misprint": {
    "paper": { "kind": "screen", "amount": 1 },
    "effects": { "chromatic": { "amount": 4, "angle": 20, "follow": 0 }, "grain": { "amount": 0.2, "size": 3 } }
  },
  "signal": {
    "effects": {
      "chromatic": { "amount": 5, "angle": 0, "follow": 1 }, "halftone": { "amount": 0.25, "cell": 5, "angle": 0 },
      "grain": { "amount": 0.25, "size": 2 }
    }
  }
}
```

- **foil** also needs `"finish": { "kind": "foil", "tint": "gold", "relief": 0.3 }` on the title, and on nothing small.
- **copy** and **carton** take tape at two corners: `tape` elements 240 × 66 px, `masking` or `kraft`, turned 45° with their
  middle 30 px from the corner, last in `elements`. Longer tape covers the title.
- `signal` has no paper.

## Modes led by stickers, tape or plastic

In these the surface carries information instead of lying over it: the tape is the line a text is written on, the sticker is
the number. Each was tried on one dense poster so far. Pieces are elements (`tape`, `sticker`, `object`); put them before the texts they carry in `elements`. Sizes are
for a page 1600 px wide.

| Mode | What to do | Fits | Watch |
| --- | --- | --- | --- |
| **die-cut** 贴纸 | The picture as a `sticker` with `sticker.shape` `cutout`, plus a row of small copies that counts something | One clear figure | Peel a corner with no text beside it: the lifted corner covers what is there |
| **shrink** 缩膜 | `film` `pulled`, amount 0.6, shine 0.7, and one `burst` sticker | Heavy type, food, goods | At 0.9 the streaks cut lines under 90 px |
| **electric** 电工胶带 | `black` tape as the ground of each vertical or horizontal label | Hours, lists, bright type | Text needs 20 px of tape on both sides |
| **masking** 纸胶带 | One strip of `masking` tape, 108 px high, for each row; the row's text in the page's dark colour | Track lists, schedules | Start the strip 45 px before the text: its torn end is rough |
| **sleeve** 文件袋 | `film` `sleeve`, amount 0.45, shine 0.6 | Patterns, instructions, papers to keep | Creases gather at the margins: try seeds until the address reads |
| **specimen** 标本 | Three strips of `masking` tape holding the picture, one `label` sticker with its name | Plants, objects, plates with leaders | Tape under the leaders, never over a text |
| **torn** 撕贴 | `torn-kraft` behind the figure, `duct` tape at two corners and over what is crossed out | Ink drawings, collage | `duct` lets the print through; only dark text reads on it |
| **dots** 圆贴 | Every number a `circle` sticker, its size growing with the value | Scales, steps, prices | Text beside the sticker, centred on it |
| **scuffed** 磨花 | `film` `scuffed`, amount 1, shine 0.9, and `holo` `label` stickers for the marked words | Black grounds, music, night | On a pale ground the scratches hardly show |

Use one kind of piece per poster, two at most. A sticker's own colours come from its `palette.preset`. Do not combine these with
a mode of the first table that also has film, folds or halftone.

## Limits found while screening

- `effects.chromatic` over 6 px doubles every small text. Keep 14 for a poster with a title alone.
- `effects.halftone` over 0.3 eats dark type on a mid-tone ground, and thin type on any.
- `wear.wear` over 0.15 cracks the ink through small text; `dirt` does no harm up to 1.
- `film` `sleeve` over 0.5 crumples the margins, where a dense page has text.
- An `overlay-sheet` covers a third of the content: only over a picture, with words of its own.
- `holo-film` over the whole page, and `ripple`, cost more reading than they give.
- A page `fold` hides twice its depth: put it between two rows, never through one.

## One detail that belongs to the subject

A mode is the ground. A single element may go further when the content asks for it, one per poster: only the seeds of a fig in gold,
the skipped day covered with black tape, the hiding places in clear varnish on black, the bird as a peeling sticker. Say why in one sentence;
without a sentence, leave it out.
