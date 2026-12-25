# Dense mode

A way of arranging a poster in which the content is as rich as the picture: 15 or more texts, six or more sizes, and one
structure that carries real information. Use it when the user says "dense mode", 「dense 那种排法」 or asks for a dense poster,
with or without a picture. Without that ask, a poster stays as sparse as `SKILL.md` makes it.

`SKILL.md` still holds: one margin, no word cut, no tracking on small text, look at the PNG. Two things differ here:

- **Lines are allowed when they carry information**: a calendar's rows, a stave, a leader from a seed to its poem.
  A line that could be deleted without losing a fact is still a decorative rule, and still out (Ours).
- **Large Latin may be set tight**, tracking -10 to -45 (Ours).

The level of density was reviewed and accepted. The numbers below are counted on 18 posters made this way, so they are a
starting point, not a law (Ours).

## 1. Let the picture make the structure

This decides whether the poster works. Do not set the picture large and fill the room around it with facts. Ask what the
drawn thing does, and let that action hold the information:

| The picture | What it does | The structure |
| --- | --- | --- |
| A walker with a long scarf | It goes on and on | The scarf runs on down the page as a time line |
| A tuba player | Plays low notes | A stave: every line is one piece of the programme |
| A bat on a wire | Hangs | The hours hang from the same wire, longer as it gets later |
| Someone leaping | Clears something | A month's timetable, jumped over at Monday |
| An opened tin of fish | Packs | Lines of type set to one width with no room between them |
| Someone blowing on soup | Waits for it to cool | A scale of temperatures, set smaller as they fall |
| Someone under a table | Hides | The count to 100, with hiding places among the numbers |
| A pigeon | Stands you up (放鸽子) | A week's diary, five days struck through |

Write the sentence "the picture ..., so the information ..." before anything else. If it does not come, take another picture
or another subject. In a set, no structure appears twice.

Skeletons to choose from: rows of a diary, a calendar, a stave or lanes, a ribbon, things hanging from a line, a scale, a field
of numbers, packed lines, leaders from a plate to a list, a section through a building, a curve over time, a contact sheet.

## 2. Write the content

- A subject with a mood: a small show, a night, a room, a habit. Trivia with a chart beside it was refused in review (Reviewed).
- 15 to 60 texts. The list in the structure gives most of them: 5 to 9 entries of two to four parts each
  (time, name, second language, note). Every entry is particular and worth reading alone.
- A Chinese title and an English one that is not its translation: 挤一挤 / Squeeze in, 天黑开门 / Good morning (upside down).
- Then what a poster needs: what it is, date, hours, place, price or limit, and one dry line at the foot.
- Places and names are invented. Say so when you hand the posters over.

## 3. Lay it out

- **Two titles** take 25 to 40% of the page together. At least one runs from margin to margin. Margin 56.
- **Sizes**, on a page 1600 wide: title 300 to 550, second title 100 to 260, a middle level at 45 to 120, small text at 30 to 44.
  The middle level is the one that goes missing: give it to the names in the list. Nothing under 28.
- **The picture** is 45 to 80% of the page's width and touches the structure: it stands on a row, hangs from the line, covers part of a
  field. Text keeps clear of it unless it clearly lies on it. Count only what is visible: a number half hidden by the picture is
  dropped, not cut.
- **Two faces**, one Han and one Latin, from [font-pairs.md](./font-pairs.md), and another pair on every poster of a set.
  `qiji` draws traditional forms and is hard to read small: keep it for a title.
- **Colour**: a full ground, one ink, one accent for one role (the day that differs, the one hot number). Take the ground from
  a colour that the picture lacks. In a set every ground is another colour.
- **Dense fx** when it is asked for: the whole stack in [dense-fx.md](./dense-fx.md). Otherwise:
- **Paper and finish** last, chosen by the content: one of the named modes in [dense-finishes.md](./dense-finishes.md). When the ground is a shape and not the palette's own background, worn papers
  can show a few px of the palette at the page's edge: look there, or take a palette whose background is the ground.

## 4. Place it by ink

Text by text, by frame, does not work at this number. Write a draft whose texts say where their ink stands, and let
[place.mjs](./place.mjs) measure and move them:

```bash
node .claude/skills/poster-layout/place.mjs draft.json --out pages      # writes pages/draft.axis.json and counts texts and sizes
node bin/axis.mjs inspect pages/draft.axis.json && node bin/axis.mjs render pages/draft.axis.json
```

`"at": { "left": 56, "top": 60, "width": 1080 }` sets a title to a width; `"at": { "left": 1010, "below": "name", "gap": 18,
"width": 534 }` packs lines of one width under each other. Generate long lists (a calendar, a count) with a few lines of script
rather than by hand.

A drawing that has to run on into a drawn shape is cut straight where its two edges are parallel, and the shape starts there with the
same width, line and colour.

## 5. Look

Render the whole set on one sheet first, then each page large. Two rounds of repairs are normal. Look for:

1. a title that touches its neighbour, or small text against the picture's outline;
2. a list pressed against the footer;
3. text that leaves the page on the right (the longest entry of the list);
4. accent text too pale on its ground: under 3:1 it is for large type only;
5. a page that would still work with another picture: its structure is not made by the picture yet, so go back to step 1.

A set is nine posters unless the user gives a number. Show it as one 3 × 3 sheet, with the single files beside it, and name the weakest.
