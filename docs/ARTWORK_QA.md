# Artwork visual QA (SOP)

Every graphic a tool generates must pass this check, and so must every combination it can generate: each
monogram frame × arrangement, seal, sign style, module and layout, over several names, scripts and seeds.
A graphic that looks right for one seed and wrong for the next fails. This applies to new graphics
as much as to existing ones: a new module, mark or layout is not done until it passes.

## The checklist

1. **Hierarchy.** Each poster has one clear hero, a lead per group, and small details. Two elements
   competing at the same size and weight is a failure. So is a sheet of equal-sized fragments.
2. **Padding.** Text or a mark inside a box has the same space on opposite sides, measured to the
   glyph ink, not to the advance width or the baseline. Example: the banner word 加速 was off-centre
   in its board.
3. **Spacing and gaps.** Repeated parts (cells, tiles, rows, columns) use one gap. Space between
   groups is larger than space inside a group. Elements that align (edges, baselines, centres)
   align exactly.
4. **Typography.**
   - Set type by script. Latin and digits are always mono. Han at display size is 黑体, or a heavy
     Song on HUD sheets. Han at label size uses the sans at the label's own weight.
   - Every text group pairs weights for contrast: a bold lead (value, state, first line, title)
     with light notes (keys, units, captions, codes). A group set in one weight reads as a grey
     block. Balance comes from size and spacing; contrast comes from weight.
   - Use only the faces the tool loads.
   - Mixed Latin and CJK on one line have matching weights.
   - No missing glyphs: the vocabulary must be set from characters the face carries.
   - No text runs out of its box.
   - The size steps follow the hierarchy.
5. **Boundaries.**
   - One edge per element: a border, a fill or a shadow, not two.
   - No coloured background panels behind clusters.
   - Each poster has no repeated or look-alike modules.

## How it is enforced

- **Code.** Set boxed text with `TextKit.fit` (`src/tools/micrographics/text.ts`), which centres the
  glyph ink in the box. Move a group of parts so the union of their ink sits on the centre. Record
  every placement with `what` (or `TextKit.record`). Do not place text in a box with hand-tuned
  baseline offsets.
- **`npm run verify:tools`.**
  - Draws every combination with `TextKit.qa` switched on. It fails when opposite paddings differ
    by more than 3 % (1 px minimum), or when ink leaves its box.
  - It also fails on missing glyphs, repeated modules (`repeats` must be 0) and a poster without
    exactly one hero.
  - It checks that each text-group module (spec, bignum, status, stamp, caution, maker, levels,
    ruler, sign, callout) draws at least two weights.
  - New boxed text must be recorded, or the check cannot see it.
- **Look at it.** Before a pull request, render the library and a few sheets and look at them. Put
  before-and-after images in the PR. Use `scripts/render-symbol-library.ts` and
  `scripts/render-tool-sheet.ts` for the renders. The automated check catches measurable faults.
  Hierarchy and rhythm still need eyes.
- **Canvas ratios.** A procedure offers a ratio (`ToolDefinition.ratios`) only after its sheet
  passes this page: `npm run render:ratio-sheet -- --tools <id> --ratios all --seeds 1,2,3` renders
  every preset at every ratio, offered or not.
