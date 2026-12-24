---
name: record-ui-demo
description: Record or update a scripted UI demo video (fake cursor, camera push-ins, MP4) of an ATOM63 Tools tool. Use when asked for a demo, 录屏, screen recording or showcase video of the studio UI, or after a tool's UI changes.
---

# Record a UI demo video

The recorder is `evertake` (its own repo, atom63/evertake). Read, in order:
`node_modules/evertake/SOP.md` (the procedure, rules and Director API), then
`docs/DEMO_VIDEOS.md` (this studio's helpers, selectors and rules).

## Steps

1. **Pick the scene.** `npm run demo:record -- --list`. If the tool has no scene, add one to
   `scripts/demo/scenes.ts` with the studio helpers (`openTool`, `step`, `workbench`, `swing`, `play`):
   a preset, one input change, a full-range `swing()` on the parameter that changes the picture most, then
   `play(d, { frames: 120 })`. 12–20 s, one video per tool. Camera calls take no duration
   (`focus(target, zoom)`, `frame(parts)`, `wide()`).
2. **Preview.** `npm run demo:record -- --preview <scene>`, then
   `npx evertake sheet demos/preview/<scene>.mp4` and look at it, plus one full frame mid-drag. Check the
   SOP's list: control and cursor in shot, the poster visibly changes, no frozen wait, camera moves go
   straight and settle, the loop's first and middle frames are two different pictures.
3. **Final.** `npm run demo:record -- <scene>` (no args for all; run the full set in the background).
   Spec cut only when asked (annotated, captioned, "what each setting does"): add `styles.spec` to the scene
   and record with `--style spec`.
4. **Deliver.** Add `--publish <folder>` and send each MP4 on its own. Videos are
   gitignored; commit only scene and config changes. Keep `npm run verify:demo-camera` green.

## Don'ts

- Don't edit or copy the recorder here: change it in atom63/evertake, then bump
  the exact `evertake` version in `package.json` (`npm i -D -E evertake@beta`).
- Don't give a camera move or the cursor its own duration or curve: they read `MOTION.camera`
  (`src/motion/tokens.ts`) through `demo.config.ts`.
- Don't zoom the page with CSS, don't use Playwright `recordVideo`, don't pad with `waitForTimeout` in `run`
  (use `hold()`), and don't make a compilation unless asked.
