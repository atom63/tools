# Sample subjects

`public/samples/*.jpg` are studio photos generated with OpenAI's image generation tool
(no reference images). Each prompt is the subject line
followed by the shared style block. Outputs (1122 x 1402) are fitted to 1200 x 1500 and saved as baseline JPEG, quality 88,
because `jpeg-js` decodes baseline only.

The older procedural renders came from `render_subjects.py`.

## Style block

Professional studio product photograph for a design catalogue, shot on a medium-format camera, 4:5 portrait framing. One single object, centred, the whole object in frame with generous empty margin on every side (object fills about 60% of the frame height), nothing cropped. Seamless plain warm light-grey paper backdrop (about #E6E3DE), perfectly even, no horizon line, no gradient vignette, no props, no text, no logos. Soft large diffused key light from upper left, a gentle soft contact shadow directly under the object only. Real materials with fine detail, crisp clean silhouette that clearly separates from the backdrop, true colours, sharp focus throughout, front three-quarter view slightly from above.

## Subjects

- `table-lamp`: A mid-century modern table lamp: a pleated linen drum shade in warm ochre yellow, a slim brushed brass stem, and a heavy round black marble base.
- `chair`: A Scandinavian dining chair in solid oiled oak with visible wood grain, a woven deep navy paper-cord seat, and a curved backrest rail; seen at three-quarter angle so all four legs read.
- `pendant`: A ceiling pendant lamp: a wide dome shade in deep forest-green enamelled metal with a white interior and a small brass top cap, hanging from a thin black cord up to a small round brass ceiling canopy, canopy and cord fully inside the frame (shown floating, no ceiling); a warm glowing bulb just visible under the rim.
- `side-table`: A round pedestal side table: a solid walnut top with a softly rounded edge, a single sculpted tulip stem in matte charcoal-black metal, and a flat round charcoal base.
- `lantern`: A traditional Chinese red silk lantern, round and ribbed with vertical bamboo ribs, gilded gold rims at top and bottom, and a long red silk tassel hanging below; a short gold hook on top.
- `camera`: A vintage silver-and-black 35mm rangefinder film camera with a short chrome lens, leatherette body and a knurled film advance lever, no brand marks.
- `headphones`: Over-ear wireless headphones in matte sage green with cream cushioned ear cups and a padded headband, standing upright.
- `sneaker`: A chunky running sneaker in off-white mesh with burnt-orange accents and a thick sculpted sole, side three-quarter view, no logos.
- `tote-bag`: A structured tan leather tote bag with two rolled handles and visible stitching, standing upright.
- `soda-can`: A single aluminium drinks can in glossy cobalt blue with a silver ring-pull top, plain with no text or graphics.
- `moka-pot`: A classic octagonal aluminium stovetop moka pot with a black bakelite handle and knob.
- `monstera`: A young monstera plant with five split leaves in a matte terracotta pot.
- `helmet`: A matte olive-green open-face motorcycle helmet with a tan leather strap and a short black visor.
- `tin-robot`: A vintage wind-up tin toy robot in red and silver with a domed head, rivets, and a small wind-up key on its back.
- `boombox`: A 1980s portable cassette boombox in charcoal grey with two round speakers, a cassette deck and a carry handle, no brand marks.
- `power-drill`: A cordless power drill in safety yellow and black with a battery pack, standing on its battery, no logos.
- `pineapple`: A single ripe pineapple with a full green crown, golden-brown skin.
- `chips-bag`: A crinkled foil bag of potato chips in bright yellow, plain with no text or logos, standing upright.
- `donut`: A single glazed ring donut with pink icing and rainbow sprinkles.
- `onigiri`: A triangular rice ball onigiri wrapped with a strip of dark nori.
- `croissant`: A golden flaky butter croissant.
- `broccoli`: A single fresh head of broccoli.
- `red-pepper`: A glossy red bell pepper with a green stem.
- `banana`: A bunch of three ripe yellow bananas.
- `watermelon-slice`: A thick triangular slice of watermelon with black seeds and green rind, standing upright.

## Main pictures and small objects

Six pictures with one main visual (`horse`, `long-coat`, `phone-off`, `tulip`, `runner`, `wave`) and the eight objects of
the Object tool (`public/objects`). Their prompts are in [batch-2.json](./batch-2.json). The objects were photographed on
plain grey and cut out with [cut_objects.py](./cut_objects.py). `long-coat` was shot in a room: its floor and shadow were
taken out the same way and the figure set back on a plain ground, so a tool can cut it out.
