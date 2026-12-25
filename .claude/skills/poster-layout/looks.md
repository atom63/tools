# Three looks, taken apart

What makes each look work, read from published posters (Ref), and how to build it here (Ours, not reviewed yet).
`"look": "lines"`, `"tiles"` or `"glass"` in `layout` has `axis generate` lay one of them over an arrangement (docs/AGENT.md).
Take one or two of the moves for a subject that asks for them; do not copy a whole poster.

## Experimental grid

- The structure is the ornament (Ref): grid lines, nodes, dimensions and angles stay visible and belong to the type they hold.
- One very large word is broken over lines or cut by the grid; everything else is small and set flush (Ref).
- Two colours and the paper, one of them for the lines or a single word (Ref).
- Here: `construction` over the page. `edges` for a page of blocks, `measure` for one object, `rays` for a direction in the
  picture, `nodes` for type treated as a drawing. Three to six elements are enough (Ours).
- Lines stop short of small type by themselves. Set `lines.count` so that only the large elements are measured: a list with
  lines along its own edges is hard to read (Ours).
- Every line comes from an element's box, so align the elements first: aligned elements share a line, loose ones make a tangle (Ours).

## Two-ink offset print

- A photo pushed to one ink on a strong ground, with grit in the solid parts and none of the middle tones (Ref).
- Two or three flat colours with a wide gap in lightness; the picture and the type share an ink (Ref).
- The photo is repeated, cropped or set in tiles, and type fills the page edge to edge (Ref).
- Here: `photo-print` with `print.method` `grit`, or `photo-tiles`. Take a subject with a clear outline: a bird, a cat, a runner.
  A cut-out in one ink over huge type in the other is the strongest use (Ours).
- Where the two inks meet they make a third colour (Ref): put `"overprint": true` on the picture or the type that lies on top,
  and keep the paler ink below. Orange under blue works; two dark inks turn to mud (Ours).
- Small type never lies on halftone dots or over the edge of a shape: give it a flat band in the ink at the foot (Ours).
- Frame repeated tiles in the shape of their canvas, or the outer rows lose heads and feet (Ours).
- `tiles.cut` `repeat` makes a crowd of one figure, `uneven` keeps a building or a street from reading as a contact sheet (Ours).
- Add `riso` or `newsprint` paper, not both paper wear and heavy grit (Ours).

## Ribbed glass

- A pane covers a part of the picture; the clear part beside it says what the picture is (Ref).
- Few colours, soft light, small quiet type, one large word (Ref).
- Here: `ribbed-glass` over a half or two thirds of the page, from edge to edge. Let the title run from the clear part into the
  glass, and lay the small type on the glass over a dark, even part of the picture (Ours).
- `glass.bend` about 0.4 keeps a cut title readable; above 0.7 it is a pattern. A second line of the title goes over the glass (Ours).
- Glass over a part of the title, with the rest in the clear, reads best; over all of it, only a very large word survives (Ours).
- Wide ribs (56 px and up) for type, narrow ones (18 to 36) for a photo alone (Ours).
- Small type on glass over a busy picture: lay a flat shape in the ground colour under the glass where the type stands, so the
  ribs stay and the picture goes. Failing that, darken the picture (`print.tone` about -0.2) and raise `glass.frost` to 3 or so.
  Type in the paper's colour is lost on the light patches otherwise (Ours).
