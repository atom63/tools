# UI demo videos

Scripted screen recordings of the real studio UI, with a fake cursor and camera push-ins. The recorder, the
SOP and the rules are `evertake`, developed in its own repo (atom63/evertake)
and installed from npm at an exact version. **Read its SOP first:**
`node_modules/evertake/SOP.md` (recording loop, pacing rules, Director API, spec style,
troubleshooting). This page holds only what is particular to ATOM63 Tools.

| Piece | File |
| --- | --- |
| Recorder, CLI, SOP, motion check | `evertake` (do not copy it here; improve it in atom63/evertake and bump the dependency) |
| Config: dev server, motion token, browser context | `demo.config.ts` |
| Scenes, one per tool, and the studio helpers | `scripts/demo/scenes.ts` |
| Posters made in the layout editor | `scripts/demo/posters.ts`; the pages they start from are in `scripts/demo/pages/` |
| Motion check (CI) | `scripts/verify-demo-camera.ts` (`npm run verify:demo-camera`) |
| Output (gitignored) | `demos/<scene>.mp4` + `demos/<scene>.jpg` cover, one video per tool |

## Record

```bash
npm run demo:record -- --list                 # scene ids ([spec] marks the spec cut)
npm run demo:record -- --preview contour      # fast 960 px pass to demos/preview/
npx evertake sheet demos/preview/contour.mp4   # contact sheet to review it
npm run demo:record -- contour                # final 1920 x 1200, 30 fps
npm run demo:record                           # every scene
npm run demo:record -- --publish <folder>
npm run demo:record -- --style spec slice-shift   # optional spec cut, 2160 x 2160
npm run demo:record -- --style x                  # every tool for posting on X: 16:9, 1920 x 1080 -> demos/<id>.x.mp4
```

Where Playwright's own Chromium is missing, set `CHROMIUM_PATH` to a Chromium binary. Needs ffmpeg on PATH.

### Variation reel (no UI, no camera)

To show what a generator can make rather than how to drive it, render a variation reel: posters only,
cut one after another, each playing its boot animation and holding, plus a burst of seeds on one
subject. No zoom and no cursor. Every adjacent pair changes the subject and at least two other axes.

```sh
npm run demo:reel -- demos/reel   # posters only: ~30 s, 1080 x 1350
npm run demo:record -- micrographics-intro    # 7 s of the editor, wide, no camera move
npm run demo:reel -- demos/reel --intro demos/micrographics-intro.mp4   # UI first, then ~24 s of posters, 1920 x 1200
```

## Motion: one token for the studio and the videos

`demo.config.ts` passes `MOTION.camera` from `src/motion/tokens.ts` as the recorder's `motion`, so every camera
zoom and pan and the cursor in the videos move on the studio's own curve and length (ease-in-out, 0.8 s), the
same token the studio's timeline reads. Change the feel only there. `verify:demo-camera` runs the recorder's
`verifyMotion` on that token, checks the studio's `cameraBetween` interpolates exactly like the videos'
camera, and checks the timeline and the config read the token.

## Studio scene helpers (`scripts/demo/scenes.ts`)

| Helper | What it does |
| --- | --- |
| `openTool(id)` | Scene `setup`: opens the tool; skips the scene (`SkipScene`) if this build has no such tool. |
| `step(d, name)` | Opens an outline step (Source, Adjust, Layout); frames the outline with the poster first so the cursor stays in shot. |
| `workbench(d)` | Camera on poster + inspector (cause and effect in one shot). |
| `stage(d)` / `bench(d)` | Poster + timeline / poster + inspector + timeline rows. |
| `swing(d, label, to, from?)` | Keys a parameter from `from` at frame 0 to `to` at mid-loop through the UI, then scrubs back. |
| `play(d, { seed, frames })` | Plays the timeline (optionally after adding a seed glide), retimed to true speed. |

Selectors: sliders by their parameter label (`d.slider(/^Detail$/)`), parameter selects by id
`param-<parameter id with dots as dashes>` (`d.select('param-slice-cut', 'rings')`), inputs as
`#tool-input-<input id>`. Labels and ids come from `src/tools/<tool>/index.ts`. The Atom63 slider and select
parts match the recorder's default UI adapter, so the config sets no `ui`.

## Studio-specific rules (on top of the SOP)

- Each scene: a preset, one input change (type or pick), one keyed swing, one 4 s loop; 12 to 20 s.
- End on a full-range `swing()` of the parameter that changes the picture's structure most (detail, cut,
  shift, levels, regions), then `play(d, { frames: 120 })`. A seed glide (`play(d, { seed: true })`) only
  where neighbouring seeds look clearly different (Sign Wall). The default timeline track is often too subtle.
- Dark studio UI, our own sample furniture, lamps and characters.
- One video per tool, sent on its own; no compilation.

## Poster scenes (`scripts/demo/posters.ts`)

`npm run demo:record -- poster-landing` films a poster being built in the layout editor; `--list` names the others.
Each scene starts on home, opens a page from `scripts/demo/pages/` that has its type set, and adds the shapes, the
paper and the movement by hand.

- The circle and the steps are shapes; the rope is typed ━ and ● in Han Sans Black.
- Use the file's own `tap`, `fill`, `seek` and `stretch` near the window's edges. The recorder's `d.click` scrolls
  such a control towards the middle first, and a wheel over the canvas moves the page instead.
- The camera stays wide in these scenes, and `holdPage` keeps the page at one size while panels open around it.
- Name a shot (`'medium'`, `'close'`, `'detail'`) in `focus()` and `frame()`; `verify:demo-camera` fails on a zoom by hand.
- `demo.config.ts` keeps `clock: 'slowmo'`: the scenes wait on the page in real time, which the stepped clock holds still.
- Paper takes over a second a frame without a GPU, so `slowly` slows the page's clock 18 times during playback.
  A slider that redraws the page goes through `slide`, which waits for each step; dragged as it comes, it stutters.
- `fold` is filmed for X (`--style x fold`); it starts in the editor on the open sheet.
- `make-radio`, `make-lines` and `make-index` (`--style x`) show a printed sheet being made step by step: the words
  typed, then wear, tape, a sticker, an overlay sheet, film and a fold. Their start pages are `radio`, `lines` and `index`.
- `tool-foil`, `tool-card` and `tool-photo` (`--style x`) each show one tool on one poster: foil on a character, a cut
  card between the title and the small type, a photo printed in ink. Their start pages are `foil`, `card` and `photo`.
- `zero-landing`, `zero-answer`, `zero-metres`, `zero-mouth` and `zero-stairs` (`--style x`, about a minute each) make a whole poster by hand from a blank page.
  The finished pages in `scripts/demo/zero/` say what is typed and where it goes; `scripts/demo/zero.ts` does it. The
  editor's first load leaves about a third of a second of black after the click on Blank page: cut it from the MP4.
