# Agent guide: ATOM63 Tools (atom63-tools)

ATOM63 Tools is the procedural image and type toolset at https://tools.atom63.io. The engine, tools
and renderer are this repository's own; the interface is built on the Atom63 design system
(`@atom63/ui-react`, `@atom63/styles`, repository `atom63/atom63-design-system`).
[README.md](./README.md) lists every command and [ARCHITECTURE.md](./ARCHITECTURE.md) explains the
engine; this file is the short version for coding agents.

## Agents

- To make pictures from the command line (configurations and the `axis` CLI), read
  [docs/AGENT.md](./docs/AGENT.md).
- To lay out a poster, copy a reference's layout or make variants, use the `poster-layout` skill
  (`.claude/skills/poster-layout`): compositions with grid frames, example pages and the layout rules.
- `npm run studio -- <folder>` opens the studio on a folder of configurations and edits them in place
  (`cli/workspace.ts`, `src/workspace/`); the public build has none of it.

## Building UI

- **Ask the design system first.** `npx atom63 build <idea>`, `npx atom63 component <slug>`,
  `npx atom63 token <name or words>` and `npx atom63 rules` answer from the installed
  `@atom63/cli`. The `atom63` MCP server in `.mcp.json` answers the same questions.
- **Compose DS components before writing markup.** A `<button>`, `<a>`, `<input>` or `<label>`
  where the system has a component fails lint (`no-raw-control`); so does a `style` prop
  (`no-inline-style`). For a value computed at runtime, set one custom property
  (`style={{ '--key-x': … }}`) and read it from CSS.
- **Take every colour from a public `--a63-*` token**, text tokens for text and fill tokens for
  fills. `npx atom63 token` says whether a token is public. A drawn mark (a keyframe diamond, a
  playhead) takes its colour as `color: var(--a63-text-…)` and paints `currentColor`, like an icon.
- **Space, radius, type and the mono face come from the DS Tailwind theme.** `src/styles.css` is
  the one stylesheet entry, in the shape of the `@atom63/create` app starter. In CSS write
  `--spacing(2)`, `--theme(--radius-md)`, `@apply text-footnote` and `--theme(--font-mono)`; in
  markup the matching utilities (`p-2`, `rounded-md`, `text-footnote`). The DS's `--a63-space-*`,
  `--a63-radius-*` and `--a63-type-*` tokens are internal and fail lint outside the DS; never add a
  scale of the studio's own. On a phone (`AppView layout="phone"`) the type steps follow iOS sizes.
- **Text takes a DS text role by its job**, which sets size, line height and weight together; never a bare
  `font-size`, a numeric `font-weight` or a grey of your own. `scripts/typeRoles.ts` lists them, desktop
  sizes here:

  | Job | Role | Size / line, weight |
  | --- | --- | --- |
  | page title | `text-title-3-strong` | 21/26, 600 |
  | group on a page | `text-headline` | 15/23, 600 |
  | panel title | `text-subhead-strong` | 13/20, 600 |
  | group in a panel, label above a field | `text-subhead-medium` | 13/20, 500 |
  | names, sentences, conversation | `text-subhead` | 13/20, 400 |
  | rows with their labels, notes, captions | `text-footnote` | 12/18, 400 |
  | timeline readings, in mono | `text-caption-2` | 11/13, 400 |

- **Spacing follows the DS spacing rule** (DS rule 18, docs page "Spacing"): one hierarchy, tight 4,
  item 8, group 16, section 24, inset 16, set in two passes: whole steps first, then measured ink to
  ink on a 2x screenshot (`npx atom63 spacing shot.png --scale 2`), with offsets in whole 4px steps
  so the ink lands within 2px of its step. Read the steps from the public `--a63-spacing-*` tokens
  (`gap-item`, `p-inset` in markup).
- **Do not restyle DS components** with `.a63-*` or `[data-slot]` selectors; pass the contract's
  axis values instead, and if a value is missing, add it to the design system.
- **Logical properties, `:focus-visible`, outline focus rings, no light/dark branches.**
- **Motion:** UI and timeline easing and durations come from `src/motion/tokens.ts`. Properties
  that animate together share one curve and one duration.
- **Artwork is not chrome.** Tool output is plain SVG rendered in Node, workers and video frames,
  so it never reads CSS variables. DS colours reach it through the generated snapshot
  `src/tools/ds/atom63Tokens.generated.ts` (`npm run sync:ds-tokens` after a DS upgrade).

## Checks

- `npm run lint` runs ESLint with the design system's own rules (`@atom63/eslint-plugin`) on
  `src/`. Findings that predate the rules sit in `atom63-baseline.json`; the counts may only come
  down. After fixing some, run `npm run lint:baseline` and commit the smaller file. Never raise a
  count to get a change through.
- `npm run verify:craft` holds every stylesheet under `src/` to the craft rules and the text roles with no
  baseline; the browser checks compare the text they meet with the same roles (`typeOnRoles`).
- `npm run verify:properties`: every past bug fix a generator can reach is a property over generated inputs
  (fast-check, `scripts/properties/`). A bug fix adds its property there, checked to fail on the code before the
  fix; [docs/PROPERTY_TESTS.md](./docs/PROPERTY_TESTS.md) lists them.
- UI changes: `npm run verify:tool-ui`, `verify:layout-ui` (the layout editor) and `verify:phone-ui`
  (Chromium; set `PW_CHROMIUM` to a Chromium binary where Playwright's own is missing).
- `npm run verify:i18n`: every UI string lives in `src/i18n` in both Chinese and English.
- Artwork: every generated graphic and every combination of it passes the visual QA in
  [docs/ARTWORK_QA.md](./docs/ARTWORK_QA.md). That covers hierarchy, equal padding measured to the ink, one gap, matched type and no missing glyphs. Set boxed text with `TextKit.fit` so `npm run verify:tools` checks it.
- Layout: generate by math decomposition, then verify on the rendered ink, never on boxes
  ([docs/LAYOUT_OPTICAL.md](./docs/LAYOUT_OPTICAL.md), `npm run verify:layout-optical`). Review samples are
  poster + verification overlay pairs.

## Before a pull request

- `npm run check:all` runs everything CI runs on a pull request, browser verifiers included. Never weaken a verifier
  to get through it.
- Regenerate instead of hand-editing: `npm run lint:baseline` (`atom63-baseline.json`), `npm run sync:ds-tokens`
  (`src/tools/ds/atom63Tokens.generated.ts`). In a merge conflict, take `main`'s version and regenerate.
- Shots: `npm run shot -- "/#<tool>" "$PWD/renders/<name>.png"` for the studio (`--root <checkout>` for a "before"),
  `npm run render:tool-sheet -- <toolId> "$PWD/renders/<tool>"` for artwork.

## This repository is public

- Code, comments, commits, pull requests, issues and CI logs can be read by anyone. Leave out private notes and
  quotes, links to private pages or chat sessions, paths of one person's machine, and pictures without a licence.
- `npm run verify:leaks` looks for secrets and local paths in the tracked files.

## Pull requests

Conventional Commit titles (`feat(ui): …`, `fix: …`) with English bodies. `main` deploys to
production on Vercel, so CI must be green before a merge.
