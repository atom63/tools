# Assets and their terms

The code in this repository is under the [MIT License](./LICENSE). That licence does not cover the assets below.

| What | Where | Terms |
| --- | --- | --- |
| Typefaces | `public/fonts/` | Each under its own open licence, most the SIL Open Font License 1.1. The files are cut to fewer characters, some with merged outlines and a new name. The licence is in a `*-LICENSE*.txt` or `*-OFL.txt` file beside the fonts (`PickedHan-LICENSES.txt` lists the Chinese display faces; `MoreSans` and `MoreSerif` are cut from Inter Tight and Newsreader; `PunctSans` and `PunctSerif` are cut from the Noto files); `ARPHICPL.txt` covers the Arphic faces. |
| Sample photos | `public/samples/`, `.claude/skills/poster-layout/pictures/` | Made with an image generation model from the prompts in `scripts/samples/PROMPTS.md`, `scripts/samples/batch-2.json` and `.claude/skills/poster-layout/pictures/manifest.json`. |
| Small objects | `public/objects/` | Photos made the same way (`scripts/samples/batch-2.json`), cut out by `scripts/samples/cut_objects.py`. |
| Drawings | `public/drawings/` | Made with an image generation model from the prompts in `scripts/samples/drawings.md`, then cut out. |
| Material plates | `public/materials/` | Rendered or computed by the scripts in `scripts/materials/`. |
| Character decompositions | `public/lettering/decompositions.json` | A subset of Make Me a Hanzi, under the GNU Lesser General Public License 3.0 or later; see `public/lettering/LICENSE.txt`. The strokes themselves (`components.txt`) are this repository's own. |
| Poster library | `public/library/` | Posters made with this studio. The pictures in them were made with image generation models or drawn by scripts. |
| Example pages | `public/pages/` | Pictures of pages made with this studio. |
| The Atom63 name, logo and marks | `public/favicons/`, `public/og.png`, wherever they appear | Not licensed for use in other products. |

Code taken from other projects, and its licences, is in [THIRD_PARTY.txt](./THIRD_PARTY.txt). Packages from npm keep the licences they ship with.
