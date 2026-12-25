# ATOM63 Tools

ATOM63 Tools (tools.atom63.io) is a browser-only procedural visual toolset: twenty-six seeded image and type tools (a photo or a few characters in, a graphic out), each with presets, a seed, a keyframe timeline and loop/video export.

Live: **https://tools.atom63.io** (production = `main`, deployed by Vercel). Branches get no Vercel preview.

## Tools

The tool index (the home page) lists them in shipping order (`src/tools/catalog.ts`); numbers never change.

| No. | Tool | id | What it does |
|---|---|---|---|
| 1 | 字符变图案 Glyph Fill | `glyph-fill` | Fills the outline of a container character with a fill character. |
| 2 | 主体抠图 Subject Mask | `subject-mask` | Cuts the subject out of a photo: cutout, silhouette, outline or check view. |
| 3 | 图像拉伸 Image Stretch | `image-stretch` | Splits the subject into cells and smears one pixel row or column across each. |
| 4 | 照片字形 Photo Glyph | `photo-glyph` | Fills the subject's silhouette (or the ground around it) with characters or a sentence, optionally in the photo's colours. |
| 5 | 切片位移 Slice Shift | `photo-slice` | Cuts the photo into strips or rings; the further from the subject's centre, the further each slice slides. |
| 6 | 等高线 Contour | `contour` | Piles the subject (or a few characters) into a mountain and draws it as contour lines; a character can be carved in as a lake. |
| 7 | 店招墙 Sign Wall | `sign-wall` | Builds a wall of shop signs from what is in the photo: behind the object, or tiled into its silhouette. |
| 8 | 图案分区 Region Pattern | `region-pattern` | Splits the photo into colour regions and fills each with a black-and-white pattern (geometric or type) by its tone. |
| 9 | 微图形 Micrographics | `micrographics` | Surrounds the subject with industrial-label or HUD micro type, barcodes, marks and readouts, every value measured from the picture; or gathers them into widget cards. The subject can be drawn as a photo, a 1-bit dither, pixels or halftone dots. Supporting graphics come from a built-in library of 45 symbols, monograms (16 frames × 8 arrangements), five kinds of Chinese seal and neon-street signboards set in Chinese and katakana. |
| 10 | 照片印法 Photo Print | `photo-print` | Prints a photo in the palette's inks the way each paper is printed: riso dots in two colours, an ink wash, flat separations, coarse dots, a photocopy, letterpress, paste-up, screen print, light ink on black card, engraved lines, box print, a till receipt, a carbon copy, a blueprint or dot matrix; or as a duotone, a stipple or one spiral line, sharp or dragged. On a page it follows the page's paper. |
| 11 | 胶带 Tape | `tape` | A torn piece of tape (masking, kraft, duct, clear, matte, black, white) or a paper clip. On a page its frame says how long it is cut. |
| 12 | 贴纸 Sticker | `sticker` | Words on a round sticker, a burst or a label, or a photo's subject cut out with a white edge; flat or holographic, and one corner can come away. |
| 13 | 叠纸 Overlay Sheet | `overlay-sheet` | A smaller translucent sheet that softens the page under it and sets the same content in its own layout. Empty fields take the page's words. |
| 14 | 小物件 Object | `object` | Photographed small things, cut out: a paper clip, a binder clip, a push pin, torn white and kraft paper, a hang tag, a blank stamp and a blank receipt. |
| 15 | 字环 Type Rings | `type-rings` | Rings of type pushed out from behind a ball that carries type too. Pushed out by whole rings the picture is the same again, so it loops without a seam. |
| 16 | 锥面字 Type Cone | `type-cone` | A word a tier round a cone or a tin, each tier turning the other way from the one above it. After half a turn the picture is the same again, so it loops without a seam. |
| 17 | 字雪花 Type Flake | `type-flake` | A word on every arm of a snowflake that turns on an arm at a time and changes its faces half way, with evenly spaced lines running out from it. After three turns the picture is the first again. |
| 18 | 裁切卡纸 Cut Card | `cut-card` | A card cut by hand into a shape (another for every seed, or five plain ones by name), in corrugated, recycled or smooth stock. It lies over large type, which shows through it as one pale colour; small type goes on top. |
| 19 | 数据图 Data Chart | `data-chart` | A few typed rows set as a table, a timeline to scale, bars, lanes or a grid. It fills its frame on a page, and the same rows change from one structure to another. |
| 20 | 长虹玻璃 Ribbed Glass | `ribbed-glass` | A pane of patterned glass (reeds, steps, waves, blocks) over the page. The photo and the type under it are refracted rib by rib, live in the editor. |
| 21 | 宫格照片 Photo Tiles | `photo-tiles` | A photo cut into even or uneven tiles, or repeated in each of them, printed in one or two inks. Some stay in place, others turn into a detail, a negative or a flat colour. |
| 22 | 构造线 Construction Lines | `construction` | Edges, nodes, dimensions or rays worked out from where the page's other elements stand, with real numbers. The lines follow when an element moves. |
| 23 | 图案底 Pattern Ground | `pattern-ground` | A page filled with stripes, braids, rings, geometric parts or strata, with a word in it that only the pattern draws: inside the letters the stripes turn, the colours change or the layers slip. Shifted by a whole number the picture is the same again, so it loops without a seam. |
| 24 | 手绘插图 Drawing | `drawing` | Hand-drawn pictures, cut out: thirteen in torn paper, nine in oil pastel, two in ink, three in felt pen, two cut-paper plants and seven painted marks. |
| 25 | 融边字 Merged Outline | `merged-outline` | Letters and small shapes with bands of colour round them. The bands of neighbours run into one island, so the outermost takes the form of the word. Pushed outward by a whole number the picture is the same again. |
| 26 | 标题字 Lettering | `lettering` | A few Chinese characters built stroke by stroke into a title. Every character of a row stands in the same square; slits, weights, whites and the gaps between characters share one unit. A shorter row is drawn larger, so that all rows come out one width. Seven hands draw the same skeleton; in five of them the strokes grow until one slit is left between them. It can lean, step down, carry a Latin line with a small tag under it, and take one surprise: a shutter, a slice, a waterline or an inline. |
| 27 | 空心字 Type Void | `type-void` | A few large letters round an empty shape, each reaching from the shape to the edge of the page. Where the shape comes near an edge the letters there are short, and on the other side long. The shape can go round, and the letters follow. |

Shared across tools:

- **Seed axis**: a continuous seed axis that glides between seeds. For many variations at once, render a batch with the `axis` CLI.
- **Animation**: a keyframe timeline per parameter and seed (`src/tools/timeline.ts`); every frame is still a plain, deterministic tool run.
- **Annotation layer**: an optional tag line and tool marks set as glyph paths (`src/tools/annotation.ts`).
- **Export**: PNG at 1/2/4x, SVG, the picture's `axis/1` configuration (JSON), and loop video (MP4/WebM), with or without the studio frame.
- **Spot separation**: an Output setting that splits the picture into one riso plate per palette role (ink, accent, secondary), previews their overprint on paper with misregistration and grain, and exports the preview plus black-on-white plates (`<name>.plate-<role>.png`), optionally as halftone dots (`src/separation/`).
- **Layout**: `#/layout` composes several pictures and text on a page grid. A tool on the index opens as a new page, and the browser keeps every page you change. A library beside the page (⌘B closes it) holds every tool's presets, flat shapes (text turns colour where it lies on one), photos, text styles, palettes, effects, papers, print finishes (foil, holographic foil, varnish, embossing), wear, folds, folded sheets with print on both sides, plastic film and sheets of acrylic (clear, frosted, dyed, scratched, with fingerprints), to click or drag onto it; "Generate" has the layout engine arrange what is there. It exports PNG, SVG and the page file.
- **Command line**: the `axis` CLI renders configurations to SVG, PNG and MP4 without the browser, and composes several pictures and text on a grid from one page file (`axis/2`), still or moving, with effects over it, a paper under it, print finishes, wear, folds, folded sheets that lie on it, a plastic film and pieces of acrylic; see [docs/AGENT.md](./docs/AGENT.md).
- **Crop, drop zone, hints** on every image tool.
- Fonts: Noto Sans SC Black subset by default, plus lazily loaded 宋体 and serif italic faces. The poster type library (thin and Traditional Song and Hei, five Latin sans; `scripts/fonts/build_poster_fonts.py`) loads only for the face set and text that need it.

Rendering runs in a Web Worker pool (`src/render/`), so slider drags and playback do not block the page. See [ARCHITECTURE.md](./ARCHITECTURE.md#render-workers-srcrender).

## Routes and layouts

- Two levels: home (the bare address, or `#index`) shows your pages, the newest posters of the library and the tools to start a new one from; `#/library` has every poster, and every page opens in the layout editor at `#/layout?page=<id>`. Links to the old tool pages (`#tools/<id>?seed=<n>&preset=<id>`) open a page with that picture on it. Pages are history entries, so the browser's back button walks them and back to home.
- **Languages**: Chinese and English, from the browser language or `?lang=zh|en`; the button at the end of the brand row switches and remembers it. Text lives in `src/i18n/` (see [ARCHITECTURE.md](./ARCHITECTURE.md#languages-srci18n)); generated artwork is never translated.
- **Phone, layout editor** (`src/layout-editor/PhoneEditor.tsx`): a touch on the page opens that element in the sheet under it; five tabs along the bottom (graphics, text, photos, palettes, arrange), undo and export on top. Nothing is dragged by hand and there is no timeline.

## Quick Start

```bash
npm install
npm run dev
npm run studio -- <folder>   # the studio on a folder of configurations (see Local workspace)
```

Open the local Vite URL, usually `http://127.0.0.1:5173/`.

## Local workspace

```bash
npm run studio -- ~/work/posters   # the studio on a folder of configurations
```

The studio opens on the folder: home lists its `*.axis.json` files, pages (`axis/2`) and single tools' configurations (`axis/1`), newest first, each with
its still; files changed since you last opened them are marked, and the list follows the folder as an
agent writes. Open one to edit it in place: changes save back 600 ms after the last one, written
sparse in a fixed key order; opening alone never writes. If the file changes on disk while it is
open, the editor reloads it, and the disk wins over a save still pending. A photo uploaded there is
stored beside the configuration; Export writes `out/<name>.png` and `.svg` (a loop, `out/<name>.mp4`).
An image input can take another configuration's still ("From a configuration"), which the file names
as `{ "from": "<path>" }`; when that configuration changes, the input renders again. A page opens in the layout editor, a
configuration on the tool's own page, which only this studio has. Before it saves over a version it did not write, the studio
keeps that version in `.axis/` beside the file, so an agent can tell what was changed by hand. Under each still is a yes and a no, and a no can say what is wrong; `axis verdicts` reads them back
(also in `.axis/`). The tool index moves to `#/tools-index`. The public site has none of this:
there a page file carries its photos inside (`axis pack`, and every export), so it opens on any computer.

## Commands

```bash
npm run lint
npm run build
npm run check:all       # exactly what CI runs on a pull request
```

Verifiers:

```bash
npm run verify:leaks            # no secrets, local paths or private links in the tracked files
npm run verify:craft            # stylesheets follow the Atom63 craft rules (no literal colours, logical properties, public tokens)
npm run verify:determinism      # same inputs -> same SVG
npm run verify:tools            # every tool: determinism, parameter extremes, presets, limits
npm run verify:layered-posters  # type over type at every page format, measured on pixels (Chromium)
npm run verify:properties       # every past bug fix as a property over generated inputs (fast-check; docs/PROPERTY_TESTS.md)
npm run verify:page             # axis/2 pages: the grid, frames, text and every tool as an element (Chromium)
npm run verify:config           # axis/1 configurations: resolving, validation, sparse writing
npm run verify:separation       # spot separation on synthetic buffers: plates, halftone, overprint, the photo pre-map
npm run verify:cli              # the axis CLI end to end, and SVG parity for every preset (Chromium; MP4 needs ffmpeg)
npm run verify:workspace-server # the local workspace's file API on a temp folder
npm run verify:workspace        # the local workspace in a browser: home, editing in place, photos, exports, chains (Chromium)
npm run verify:stale-chunk      # a tab opened before a deploy: opening a page reloads once instead of showing an error (Chromium)
npm run verify:i18n             # zh + en dictionaries complete, no untranslated UI text
npm run verify:layout-ui        # the layout editor: frames drawn, moved and turned by hand, export equal to the CLI's (Chromium)
npm run verify:tool-ui          # tool UI smoke test incl. upload and export, in English (Chromium)
npm run verify:library         # the poster library: its files, and that every page in it is drawn in full
npm run verify:phone-ui         # phone in Chinese: index home, the layout editor, a tool's steps, export, tool switching and back, language switch (Chromium)
npm run verify:render-worker    # Node, worker and inline renders are byte-identical
npm run verify:ds-tokens        # fails when the design-system token snapshot is stale
```

Other scripts:

```bash
npm run bench:tools       # time tool.run per tool in Node
npm run bench:ui          # main-thread long tasks and playback fps on a production build
npm run render:tool-sheet # contact sheet of a tool's presets and seeds
npm run render:ratio-sheet # presets across canvas ratios (--tools, --ratios all, --seeds)
npm run sync:ds-tokens    # refresh the design-system token snapshot
npm run shot -- / out.png # a 2x screenshot of a studio route (--width, --root <checkout> for "before" shots)
```

Browser verifiers use Playwright's Chromium. If the installed browser build does not match, set `PW_CHROMIUM` to a Chromium executable path (the verifiers and `sync:ds-tokens` read it; `bench:ui` and `demo:record` do not yet).

## CI and deploy

- **CI** (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `main`:
  - `engine`: lint (incl. the Atom63 design-system rules), `verify:leaks`, `verify:craft`, build, `verify:i18n`, `verify:determinism`, `verify:tools`.
  - `layout`: the layout solver, bench and optical checks, every poster verifier, `verify:properties`.
  - `files`: `verify:config`, `verify:page`, `verify:invariants`, `verify:separation`, `verify:cli`, `verify:workspace-server`, `verify:demo-camera`.
  - `editor` and `studio`: the browser verifiers.
- **Deploy**: Vercel builds production only, with no branch previews. `main` goes to production at https://tools.atom63.io, so merge to `main` only with CI green.

## UI demo videos

`npm run demo:record` records a scripted demo of each tool in the real UI: a fake cursor driving real clicks, slider drags and typing, camera push-ins, 2x frames, 1920 x 1200 MP4s in `demos/`.

```bash
npm run demo:record -- --list              # scenes
npm run demo:record -- --preview contour   # fast pass while writing a scene
npm run demo:record                        # every scene, one MP4 per tool
```

The recorder, its SOP and rules are the shared [`evertake`](https://github.com/atom63/evertake) package from npm; this repo keeps the scenes (`scripts/demo/scenes.ts`) and `demo.config.ts`. Studio notes: [docs/DEMO_VIDEOS.md](docs/DEMO_VIDEOS.md). Agents use the `record-ui-demo` skill in `.claude/skills/`.

## Project Map

- `src/tools/`: the tools (one folder each), the tool catalog, shared image/mask helpers, timeline, seed axis, annotation layer, design-system token snapshot.
- `src/render/`: the Web Worker render pool, output cache and upload decoding.
- `src/main.tsx`, `src/router.tsx`, `src/theme.tsx`: the app entry, its TanStack Router routes (hash history) and the theme provider (the DS personalization controller from `@atom63/ui-react/theme`, in `src/hooks/usePersonalization.ts`: mode, theme, brand, surface, type scale and radius, set from the DS Appearance menu or ⌘,), in the shape of the `@atom63/create` app starter. Every desktop page is a DS `AppView` window frame (`chrome="flush"`): the top bar, the panel, the main region, and in the local workspace's tool page the inspector as the aside and the timeline as the docked bar.
- `src/pages/`: the index, the layout editor, and the local workspace's home and tool page; `src/components/` the studio's components (`tool-page/` for the tool page's pieces, `phone/` for the phone's); `src/hooks/` and `src/lib/` the hooks and helpers they share; `src/styles/` the stylesheets by area, imported in order from `src/styles.css`.
- `src/engine/`: parameter definitions, the seeded PRNG, the grain pass and SVG to PNG, shared by the tools.
- `src/io/`: PNG/SVG/JSON and video export.
- `scripts/`: verifiers, benches, the demo recorder (`scripts/demo/`), sample and font builders, and the Blender scripts behind `public/materials/` (`scripts/materials/`).
- `docs/`: the agent guide (`AGENT.md`), the demo video SOP, the artwork visual QA SOP (`ARTWORK_QA.md`).

## Design System

The studio UI consumes the Atom63 design system from npm (`@atom63/ui-react`, `@atom63/styles`, pinned betas):

- `src/main.tsx` imports `@atom63/ui-react/styles.css` and wraps the app in `Atom63Theme` (dark mode, modern theme). `index.html` sets the same mode on `<html>` so portaled popups match.
- Controls are DS components (`Button`, `Select`, `Slider`, `Input`, `Switch`, `Tabs`, `SegmentedControl`, `Popover`, `Collapsible`, `TabBar`, `AppView`, …). Studio CSS reads only public `--a63-*` tokens for colour, text and focus.
- Geist and Geist Mono (the faces the DS font tokens name) are served from `public/fonts/`. Micrographics sets type by script. Latin, digits and kana use M PLUS 1 Code. Display Han uses 黑体 (label sheets) or a heavy Song (HUD sheets). Small Han uses Noto Sans SC at the label's weight (`scripts/fonts/build_label_fonts.py`). All of these are OFL; [ASSETS.md](./ASSETS.md) covers the rest.
- Tool output is plain SVG that must render the same in Node, in workers and in rasterised video frames, so it never reads CSS variables. `npm run sync:ds-tokens` resolves the DS tokens in a browser and writes `src/tools/ds/atom63Tokens.generated.ts`; `npm run verify:ds-tokens` fails when that snapshot is stale. Run the sync after upgrading the DS.
- From that snapshot: the "With UI" loop frame is painted in DS light or dark mode with Geist embedded, and every tool gets optional `Atom63 ·` palette presets. The tools' own palettes stay the defaults.

After `npm install`, use `npx atom63 component <name>` / `npx atom63 token <name>` to look up a component contract or token before adding UI.

## Read next

- [ARCHITECTURE.md](./ARCHITECTURE.md) before changing the engine, the render workers or adding a tool.

## License

The code is under the [MIT License](./LICENSE). Fonts, pictures and the Atom63 name and logo have terms of their own:
see [ASSETS.md](./ASSETS.md).
