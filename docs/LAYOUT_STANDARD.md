# The layout standard

What every poster the layout engine sets (`src/tools/layout/`) must meet, how it is measured, and why.
`npm run verify:layout-bench` (`scripts/bench-layout.ts`) runs it in CI: hard rules fail the build, soft
scores are printed against `scripts/fixtures/layout-bench.json` for review on sample sheets. How a layout is
generated and verified on its rendered ink is in [LAYOUT_OPTICAL.md](./LAYOUT_OPTICAL.md).

## Where it comes from, and what it adds

The published layout benchmarks measure geometry. They check where boxes sit against a saliency map, on
one dataset, at one aspect ratio. They do not check that the text is set correctly, readable, complete or
the same every time. This standard keeps their geometric measures and adds the type and robustness
rules a printed poster needs.

| Source | What it measures | Here |
| --- | --- | --- |
| PosterLayout (CVPR 2023): Val, Ove, Ali, Und, Uti, Occ, Rea | Validity, overlap, alignment, underlay, utilisation, occlusion, readability on one dataset of 9:16 posters | Val → H2, Ove → H4, Occ → H5 and R2 (at the art's real ink, not a predicted saliency map), Ali and Uti → soft scores. Und does not apply: there are no underlay boxes. Rea is replaced by R1 (WCAG contrast). |
| CGL-GAN (IJCAI 2022): R_com, R_shm, R_sub, R_ove, R_und, R_ali, R_occ | The same family of measures, on e-commerce posters | Same mapping as above |
| W3C clreq, Requirements for Chinese Text Layout (2026 note); W3C JLREQ | Line-start and line-end prohibitions (禁则), no lone last character | H9, H10 |
| WCAG 2.2, 1.4.3 Contrast (Minimum) | 4.5:1 for text, 3:1 for large text | R1 |
| docs/ARTWORK_QA.md (this repo) | Hierarchy, padding to the ink, matched type, no missing glyphs | H6, H7, H11 |
| Our own rules | Nothing lost, safe area, determinism, mirror symmetry, scale-free thumbnails, crops that keep the object, speed | H3, H8, H12–H14, R4–R6 |

## Corpus

**Plans.** 25 texts × every structure × mirrored or not × 5 canvas ratios (4:5, 3:4, 1:1, 16:9, 9:16).

The texts cover:
- Chinese titles of 1, 2, 3, 4, 6, 8, 12, 16 and 24 characters
- mixed Chinese and Latin
- a one-word and a seven-word Latin title
- numbers and dates
- heavy punctuation (「」（）：)
- a body with an unbreakable URL
- title only, and no title
- a long subtitle, and a long meta
- kana
- three scripts the faces do not cover: Traditional Chinese, Japanese kanji outside GB2312, and Korean

**Renders.** Every tool's layout preset through the real layer:
- 20 picks at 4:5 (the picks wrap round the structures and their mirrors)
- 10 picks at 1:1 and at 16:9 Each one is checked against the art's real ink, which is the tool's occupancy cells placed where the layer placed them.

## Visual review

The rules below are necessary, not sufficient: a page can pass all of them and still not be good. Every
structure is also judged on a review sheet (one card per structure × ratio × text, accept / reject with an
optional note). A structure ships only with the review's approval; the review kept type behind
the object (short titles) and the cropped bleed (portrait and square) and removed the other eight. Where a
review rejects a structure for some texts or pages only, that becomes an eligibility rule in `posterIssues`.

## Hard rules

Each structure meets these by itself, or it hands the pick to the next structure that does (`choosePoster`). The bench reports how often each structure fits by itself.

| Id | Rule | Threshold |
| --- | --- | --- |
| H0 | Every structure plans every text without an error | none thrown |
| H1 | Every coordinate is finite | no NaN or Infinity |
| H2 | Type stays on the page (Val) | none off |
| H3 | Type stays in the safe area | ≥ ⅓ margin from the trim. Marginalia may use the margin |
| H4 | No two runs of type overlap (Ove) | 0 px |
| H5 | Body, subtitle and meta stay clear of the art's box (Occ) | 0 px |
| H6 | The title leads | ≥ 3 body sizes, and larger than every other run |
| H7 | Nothing is too small to read | ≥ 0.75 body size |
| H8 | No text is lost | every field appears in full, in order |
| H9 | Line breaking follows clreq 禁则 | no line or column starts with closing punctuation (，。、；：！？）」』》…) or ends with an opening bracket (（「『《) |
| H10 | No lone last character (孤字) | a body's last line holds ≥ 2 characters, punctuation aside |
| H11 | Every glyph is drawn for supported scripts; missing glyphs are reported for the rest | 0 missing; otherwise `stats.layoutMissingGlyphs` > 0 |
| H12 | Deterministic | the same input gives the same plan |
| H13 | Mirror symmetry | pick n + 10 is pick n reflected |
| H14 | Speed | plan p95 ≤ 20 ms |
| R0 | Every tool renders every pick | no NaN in the SVG |
| R1 | Contrast (WCAG 2.2) | ink on ground ≥ 3:1 (large type). Small type ≥ 4.5:1: under 24 px it is drawn in `readableInk`, the ink mixed toward black or white until it reaches 4.5:1. Accent type ≥ 3:1; a weaker accent is mixed toward the ink until it reaches 3:1 (`readableAccent`) |
| R2 | Small type is off the art's ink | 0% of any small run on inked cells |
| R3 | A title over the art sits behind it or is haloed | ≤ 2% bare overlap |
| R4 | The art stays visible | ≥ 60% of its ink on the page, and its box ≥ 6% of the page |
| R5 | Deterministic SVG | byte-identical |
| R6 | A 480-px thumbnail keeps the composition | same structure and runs; art position and size within 3% |

## Soft scores

Soft scores are means per structure over the supported-script plans. They pull against each other: more art
means less utilisation, and a tighter grid means more whitespace. So they are printed against the baseline
and judged on sample sheets, not gated. `--write` stores a new baseline after a reviewed change.

| Score | Definition | Better |
| --- | --- | --- |
| ali | PosterLayout alignment: mean over elements of −log(1 − d), where d is the distance to the nearest of six alignment lines of another element, as a share of the page | lower |
| uti | PosterLayout utilisation: share of the art-free page the type covers | context |
| balance | Distance of the centre of mass (type plus art, by area) from the page centre, by half the diagonal | lower |
| white | Share of the page that neither the type nor the art covers | context |
| scale | Largest title size divided by body size | context |
| edges | Distinct start edges of the type, on the 2% step | lower |
| ladder | Share of vertical gaps between neighbouring runs that land on a whole 2% step (± a quarter step) | higher |
| wordcut | Share of title cuts at a word break (a space, or a BudouX or ICU phrase break) | higher |
| art | The art box's share of the page | context |

## Known limits

- **Japanese kanji outside GB2312 and Big5 level 1, and Hangul.** The faces are subsets. These characters are drawn as nothing; the layer counts them in `layoutMissingGlyphs` so the studio can warn. Traditional Chinese (Big5 level 1) loads on demand for the faces that have a Traditional partner (docs/LAYOUT_OPTICAL.md, Faces); the mono and italic faces have none.
- **ladder is low for stack.** Its title lines are set on a tight pitch tied to the type size, not to the 2% step.
- **A long title on a wide page.** Type behind the object takes titles of up to eight characters and the crop takes no wide page, so a long title at 16:9 falls to the structure with fewer issues. The review rejected both there; it needs a structure of its own.

## Running it

```sh
npm run verify:layout-bench                                  # hard rules, soft scores against the baseline
npx tsx scripts/bench-layout.ts --report out.md              # the full report as Markdown
npx tsx scripts/bench-layout.ts --write                      # store the soft scores as the new baseline
npx tsx scripts/bench-layout.ts --quick                      # 4:5 renders only
```
