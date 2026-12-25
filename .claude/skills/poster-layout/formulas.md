# Formulas: a poster asked for in one line

`点子 + 视觉 + fx + deco，题目 XX，N 张`, for example 「满色大字 + 错版 + 电工胶带，题目 夜班，1 张」. Four kinds of short names:

- **点子 idea** (9): how the information grows out of the subject. 拆开看 X, A 当 B, 假装是 X.
- **视觉 look** (12): layout, type, colour, picture and surface in one. 满色大字, 双色叠印.
- **fx** (11): what happens to the print and the paper themselves. It cannot be peeled off. 错版, 烫金.
- **deco** (14): what lies on top. It can be peeled off. 贴纸, 封膜.

The names, looks and pairings are ours, taken from sets of finished posters (Ours).

## Read a request

```bash
axis formulas                                                  # every name with one line each
axis formulas "满色大字 + 错版 + 电工胶带，题目 夜班，1 张"         # what each name means, how it is built, a page to start from
axis apply poster.axis.json "错版 + 封膜" -o poster-2.axis.json   # puts fx and films on a page
```

Without `axis` on the PATH use `node bin/axis.mjs`. Run `axis formulas` with the request as it was typed, always, before you design anything. It also says which names do not go
together, and which words it does not know: those are plain wishes, follow them.

What is left out:

- **Subject** is the only part that must be there. Missing: ask, or take a set from `copy.json` for a test.
- **Idea**: choose one, another for each poster of a set. 「因为它在 ___，所以信息排成 ___」 must fill in.
- **Look**: choose by the subject, no look twice in a set. 假装是 X takes none: the page looks like X.
- **Fx and deco**: the look's own surface stays. An fx takes the place of that surface; a deco is added to it.
- **Number**: nine. **Language**: Chinese and English. **Density**: dense ([dense-mode.md](./dense-mode.md)), unless 留白 is asked for.
- 平印 is no fx and no deco. "Dense fx" is both, stacked ([dense-fx.md](./dense-fx.md)).

## Build it

1. Open the page file of the look in [formulas/](./formulas) and keep its structure, faces and surface. Change the
   words, the picture and the number of rows, and give the palette the colours of the subject, as many and as strong as in the file. The files show how a formula is built, not what the poster says.
2. Let the idea decide where the facts stand, before the surface goes on.
3. `axis apply` for the fx and the films. Build the other deco into the page: the piece carries a fact (a strip of tape
   for each row), so it is placed with the text, and stands before that text in `elements`. Its own page file shows how.
   `axis inspect` does not see blur or doubling: read the smallest text on the render at full size.
4. `axis check`, `axis inspect`, render, look at it.

## Add or change a name

Edit `src/formulas/formulas.json`, the one list, and add a page file to `formulas/` that shows it. `npm run verify:page` and
`npm run verify:cli` check both.
