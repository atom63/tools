# Materials

The plates in `public/materials/`: what tape, stickers, translucent paper, plastic film, acrylic and a worn sheet look like. All
of them are ours. A thin sheet or strip is pulled, crumpled and pressed flat by Blender's cloth simulation (`*_sim.py`),
then lit and path traced (`*_light.py`), and `pack.py` makes JPEGs of the renders. The scuffed film, the tracing
paper, the worn sheet and the marks on acrylic are computed with numpy (`film_scuffed.py`, `vellum.py`, `wear.py`, `acrylic.py`).

```sh
python3 -m venv .venv && .venv/bin/pip install bpy numpy pillow   # bpy names the Python version it needs
PYTHON=$PWD/.venv/bin/python scripts/materials/make.sh /tmp/materials
```

| Plate | What it holds |
| --- | --- |
| `tape-<kind>` | A strip six times as long as wide. Upper half: its colour. Lower half: how much it covers. |
| `vinyl` | Red: shade, half grey where flat. Green: what it mirrors. |
| `vellum` | Upper half: how the sheet leans across (red) and down (green), and how far it stands off the page (blue). Lower half: where its fold left it white. |
| `foil` | The colours of holographic foil. |
| `film-<kind>` | The light on a film over black; the shader screens it over the page. |
| `acrylic`, `acrylic-2` | Upper half: hairline scratches by the way they run, across (red), down (green) and diagonal (blue). Lower half: fingerprints (red), wipes and palms (green), dust (blue). |
| `wear`, `wear-2` | Red: how rubbed. Green: how it leans to the light, half grey where flat. Blue: how grimy. |

Everything is lit from the upper left (`LIGHT` in `src/surface/surface.ts`), so a new plate has to be too. After a change
run `npx tsx scripts/verify-determinism.ts --write`; only the hashes of the pieces may differ.
