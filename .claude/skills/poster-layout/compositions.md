# The compositions

Twenty compositions named in published layout guides, in six families of our own, and four with type over type.
Frames are for the default 4:5 grid (12 columns × 15 rows), as `columns / rows`. They are our translation of the
diagrams' proportions to that grid, so treat them as a first draft to adjust.

"Engine" says whether `src/tools/layout` has it: yes, part or no.
A page file can make all of them.

## Split 切分: the page is cut into blocks

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Top and bottom 上下 | 1–12 / 1–7 | Title 1–12 / 9–12, information below | The default. Picture and text may swap. Avoid an even half: let one side lead | yes (`picture`) |
| Top, middle, bottom 上中下 | 1–12 / 5–12 | Title 1–12 / 1–3, information 1–12 / 14–15 | A wide picture. The top and bottom bands need not be equal | no |
| Left and right 左右 | 5–12 / 1–15 | 1–4 / 1–15, often a vertical title | A tall picture. Hard to balance: the narrow side needs heavy type | part |
| Thirds 三分 | Subject on a crossing, about column 4 or 8 and row 5 or 10 | In the free two thirds | A picture with its own space. Also drawn as three bands | no |
| Compound 复合 | 1–5 / 4–15 and 7–12 / 10–15 | Title 7–12 / 1–8 | Two pictures and a title. Keep the three blocks on shared edges | part |

## Axis 轴线: everything shares one line

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Centred 居中 | 3–10 / 4–11 | Title 1–12 / 1–3, information 1–12 / 13–15, all `center` | The safest one. Needs clear steps in size, or it goes flat | yes (`picture`, `foot`) |
| Symmetric 对称 | 1–4 and 9–12 / 1–15 | On the axis, 5–8 | Formal subjects. Easy to control, a little stiff | no |
| T shape T 字 | 4–9 / 4–11 | Title 1–12 / 2–4, over the picture's top edge | A title that wants width. The overlap must be clear, not a touch | part |
| Cross 十字 | 4–9 / 1–15 | Title 1–12 / 8–10, across the picture | An upright subject. Split the title between words, and cross where the subject is narrow | part (`behind`) |

## Edges 四边: type runs along the paper's edges

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Four corners 四角 | 4–9 / 4–12 | One character each: 1–4 and 9–12 / 1–4 and 12–15 | Exactly four characters, read left to right, then down. Passed review | yes (`layout.corners`) |
| Surround 全包围 | 4–9 / 4–12 | On all four sides | Plenty of short text. Keep one reading start, top left | yes (`layout.surround`: `on`) |
| Half surround 半包围 | 4–12 / 1–11 | 1–3 / 1–15 and 1–12 / 13–15 | As surround, with more air | yes (`layout.surround`: `half`) |
| On the edge 贴边 | Small, against an edge | Small, on the margins, centre empty | A subject with an attitude; form over function | yes (`layout.surround`: `edge`) |

## Path 路径: blocks lead the eye along a line

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Diagonal 对角 | 1–7 / 1–9 | Title 7–12 / 9–14 | Two weights in opposite corners. Something small in the other two corners keeps it from tipping | yes (`layout.surround`: `diagonal`) |
| Curve 曲线 | Three or four blocks, left and right in turn, in different sizes | Beside each block | A sequence. The path needs one start and one end | yes (`layout.surround`: `curve`) |

## Group 成组: like things together

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Repeat 重复 | 3 × 3 equal cells, or one word many times, each a little different | Outside the repeated field | Repeat something that changes, such as a colour that deepens (Ours). Repeating the title block with its information row was rejected in review | no |
| Scatter 散点 | 5 to 9 of a kind, in clearly different sizes, some off the page | One calm block | Products, food, play. Vary size and density, or it looks spilled | no |
| Radial 放射 | Strips from one centre | At the centre or on the strips | Music, energy. The centre belongs to the title | no |

## Layers 叠压: two texts in one place

A Han title and a Latin one, told apart by script and colour (docs/LAYOUT_OPTICAL.md, "Type over type"). No picture. All from Generate.

| Composition | Han title | Latin title | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Cross 相交 | A column from the top right | Rows from the bottom left | They meet once, on one character. Give the lower text `textOver` | yes (Generate) |
| Cover 盖住 | Across the head | A column of words under its foot, in the back colour | Only the first word is half hidden | yes (Generate) |
| Ground 垫底 | Over a middle row | Capitals from margin to margin, in the back colour | Three words or more. Small text in the gaps, never on a letter | yes (Generate) |
| Press 压印 | In the back colour | Small, in the ink, into the title's foot | The small text has to stay readable on the title | yes (Generate) |

## Density 密度: all of the page, or almost none

| Composition | Picture | Text | Use, and watch for | Engine |
| --- | --- | --- | --- | --- |
| Full bleed 满版 | The page, `fit: cover`, frame in px | On the picture's calmest part | One strong picture. Check the contrast where the type stands | part (contour, sign wall) |
| Large whitespace 大留白 | 8–10 / 1–4 | Small, far from the picture, on the margins | A quiet subject. Two or three elements; the empty part must be one piece | no |
