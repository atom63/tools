import type { Page } from 'playwright'
import { type Director, type Scene, SkipScene } from 'evertake'
import { posterScenes } from './posters'
import { zeroScenes } from './zero'

/**
 * One scripted demo per tool. Each scene starts with the tool already open in the single view and
 * the cursor resting near the bottom right; the recording starts after the first render.
 *
 * The desktop is an editor: the outline (steps) at the start, the canvas in the middle, the inspector (the
 * step's controls) at the end and the timeline docked along the bottom.
 *
 * Camera rule of thumb: push in (1.5–1.8x) only to show what is being typed or picked, then pull back to
 * the "workbench" framing (poster + inspector) while the result re-renders, so the viewer sees cause and effect.
 * Each scene ends by playing the timeline (a parameter swing or a seed glide), so the picture moves.
 */

/** Picks `value` in the choice with `id`: a click where its options stand side by side, else its list is opened first. */
async function choose(d: Director, id: string, value: string) {
  const shown = d.page.locator(`#${id} button[data-value='${value}']`)
  await d.page.locator(`#${id}`).waitFor({ state: 'visible' })
  if (await shown.count()) await d.click(shown)
  else await d.select(id, value)
}

/** Only the local workspace has a page for each tool: `AXIS_WORKSPACE=<folder> npm run demo:record`. */
function needsToolPages() {
  if (!process.env.AXIS_WORKSPACE) throw new SkipScene('tool pages are only in the local workspace: set AXIS_WORKSPACE to a folder')
}

/** Opens `tool`, waits for its first render and parks the mouse. */
function openTool(tool: string) {
  return async (page: Page, baseUrl: string) => {
    await page.goto(`${baseUrl}#tools`)
    needsToolPages()
    await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 30_000 })
    await page.locator('#tool').click()
    const option = page.locator(`[role='option'][data-value='${tool}']`)
    await page.locator("[role='option']").first().waitFor({ state: 'visible' })
    if ((await option.count()) === 0) {
      await page.keyboard.press('Escape')
      throw new SkipScene(`tool ${tool} is not in this build`)
    }
    await option.click()
    await page.waitForSelector('.poster-frame img', { timeout: 30_000 })
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1500)
  }
}

const preset = (d: Director, index: number) => d.page.locator('.preset-card').nth(index)

/**
 * Turns to one stage of the editor: the desktop shows them all at once, so this only brings its column
 * into the shot with the poster (Input for Source, Procedure for Adjust and Layout). Motion is the
 * Output bar's timeline, along the bottom of every shot.
 */
async function step(d: Director, name: 'Source' | 'Adjust' | 'Layout' | 'Motion') {
  if (name === 'Motion') return
  await d.frame([name === 'Source' ? INPUT : PROCEDURE, POSTER])
  await d.hold(250)
}
const thumb = (d: Director, index: number) => d.page.locator('.image-input__thumb').nth(index)

const INPUT = { at: '.input-column', axis: 'x' as const }
const PROCEDURE = { at: '.procedure-column', axis: 'x' as const }
const POSTER = { at: '.poster-frame > img, .poster-frame > canvas, .poster-frame > :first-child' }
const TIMELINE = { at: '.timeline' }
const TIMELINE_ROWS = { at: '.timeline', axis: 'y' as const }

/** Poster + timeline in one frame (the timeline is full width, so this is the whole editor). */
function stage(d: Director) {
  return d.frame([POSTER, TIMELINE])
}

/**
 * Plays the timeline for `frames` frames (default 90: 3 s of the 4 s loop) and pauses. With `seed`, first adds a seed track,
 * so the picture glides through neighbouring seeds. The playback is retimed to the timeline's real speed.
 */
async function play(d: Director, options: { seed?: boolean; frames?: number } = {}) {
  // Frame poster + timeline first, so the camera travels while the cursor heads for the timeline.
  await stage(d)
  if (options.seed) {
    // The seed axis is always the timeline's first row; its + animates it.
    await d.click(d.page.getByRole('button', { name: 'Animate the seed axis' }))
    await d.hold(300)
  }
  const readout = d.page.locator('.timeline__readout')
  const read = async () => {
    const text = (await readout.textContent()) ?? ''
    const match = /\/\s*([\d.]+)\s*s\s*·\s*(\d+)\/(\d+)/.exec(text)
    if (!match) throw new Error(`unexpected timeline readout "${text}"`)
    return { seconds: Number(match[1]), frame: Number(match[2]), count: Number(match[3]) }
  }
  const toggle = d.page.getByRole('button', { name: /^(Play|Pause)$/ })
  await d.hover(toggle)
  await d.hold(200)
  const first = await read()
  const fps = first.count / first.seconds
  const wanted = Math.min(options.frames ?? 90, first.count)
  await d.animate(async () => {
    await d.press()
    let previous = first.frame
    let advanced = 0
    while (advanced < wanted) {
      await d.page.waitForTimeout(30)
      const { frame } = await read()
      advanced += (frame - previous + first.count) % first.count
      previous = frame
    }
    await d.press()
    return advanced / fps
  })
  await d.hold(600)
}

/** Poster + inspector in one frame. */
function workbench(d: Director) {
  return d.frame([POSTER, PROCEDURE])
}

/** Poster + inspector + the timeline's rows in one frame, for keying a parameter. */
function bench(d: Director) {
  return d.frame([POSTER, PROCEDURE, TIMELINE_ROWS])
}

/**
 * Keys a full-range swing on one parameter, the way a person would in the studio: (optionally set the start
 * value,) key it at frame 0 with its ◆, scrub the playhead to the middle, drag the slider to `to`, which auto-keys
 * it, and scrub back to the start, which already shows the motion. Positions are 0..1 along the slider track.
 * Pick the parameter that changes the picture most and swing it end to end: a subtle loop reads as a still.
 */
async function swing(d: Director, label: string, to: number, from?: number) {
  const slider = d.slider(new RegExp(`^${label}$`))
  const playhead = d.page.getByRole('slider', { name: /Playhead/ })
  // The parameter's slider is in the inspector on the Adjust step; the timeline is docked below every step.
  await step(d, 'Adjust')
  await bench(d)
  if (from !== undefined) await d.drag(slider, [from], { msPerStop: 500, pause: 120 })
  await d.click(d.page.getByRole('button', { name: new RegExp(`^(Animate|Keyframe) ${label}`) }).first())
  await d.hold(250)
  await d.drag(playhead, [0.5], { msPerStop: 700, pause: 150 })
  await d.drag(slider, [to], { msPerStop: 700, pause: 200 })
  await d.drag(playhead, [0], { msPerStop: 1000, pause: 200 })
}


/** Spec style: the track of a slider, the element its spec marks go on. */
const track = (d: Director, label: RegExp) => d.track(d.slider(label))

export const scenes: Scene[] = [
  ...posterScenes,
  ...zeroScenes,
  {
    id: 'camera-push-in',
    setup: openTool('photo-glyph'),
    title: '镜头推拉 Camera push-in',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 0))
      await d.hold(600)
      await step(d, 'Motion')
      await stage(d)
      // Camera only: drop the default swing so the move is the whole story.
      await d.click(d.page.getByRole('button', { name: /^Remove .* track/ }).first())
      await d.hold(300)
      await choose(d, 'timeline-add', '__camera')
      await d.hold(600)
      // On the pushed-in key, push further: the keys ease into it and back out.
      await d.drag(d.page.getByRole('slider', { name: /Playhead/ }), [0.4], { msPerStop: 700, pause: 150 })
      await d.hold(400)
      await d.drag(d.slider(/Camera zoom/), [0.42], { msPerStop: 700, pause: 200 })
      await d.hold(700)
      await d.drag(d.page.getByRole('slider', { name: /Playhead/ }), [0], { msPerStop: 900, pause: 200 })
      // A taller timeline leaves a smaller picture: frame the whole poster so the push-in reads.
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'glyph-fill',
    setup: openTool('glyph-fill'),
    title: '字符变图案 Glyph Fill',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 3))
      await d.hold(700)
      await step(d, 'Source')
      await d.focus(d.page.locator('#tool-input-container'), 'close')
      await d.type(d.page.locator('#tool-input-container'), '光', 150)
      await workbench(d)
      await d.hold(800)
      await swing(d, 'Detail', 0, 0.75)
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'subject-mask',
    setup: openTool('subject-mask'),
    title: '主体抠图 Subject Mask',
    async run(d) {
      await d.hold(500)
      await workbench(d)
      await step(d, 'Source')
      await d.click(thumb(d, 2))
      await d.hold(700)
      await step(d, 'Adjust')
      await choose(d, 'param-mask-view', 'outline')
      await d.hold(700)
      // A cut-out has no structural axis to swing, so end on a camera push-in on the subject.
      await step(d, 'Motion')
      await bench(d)
      await choose(d, 'timeline-add', '__camera')
      await d.hold(400)
      await d.drag(d.page.getByRole('slider', { name: /Playhead/ }), [0.5], { msPerStop: 700, pause: 150 })
      await d.drag(d.slider(/Camera zoom/), [0.7], { msPerStop: 700, pause: 200 })
      await d.drag(d.page.getByRole('slider', { name: /Playhead/ }), [0], { msPerStop: 900, pause: 200 })
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'image-stretch',
    setup: openTool('image-stretch'),
    title: '图像拉伸 Image Stretch',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 0))
      await d.hold(700)
      await workbench(d)
      await d.drag(d.slider(/^Share$/), [1], { msPerStop: 600, pause: 150 })
      await d.hold(500)
      await swing(d, 'Reach', 1, 0)
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'photo-glyph',
    setup: openTool('photo-glyph'),
    title: '照片字形 Photo Glyph',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 1))
      await d.hold(700)
      await step(d, 'Source')
      await d.focus(d.page.locator('#tool-input-fill'), 'close')
      await d.type(d.page.locator('#tool-input-fill'), '灯下', 150)
      await workbench(d)
      await d.hold(800)
      await swing(d, 'Detail', 0, 0.7)
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'slice-shift',
    setup: openTool('photo-slice'),
    title: '切片偏移 Slice Shift',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 3))
      await d.hold(700)
      await workbench(d)
      await step(d, 'Source')
      await d.click(thumb(d, 1))
      await d.hold(800)
      await swing(d, 'Shift', 1, 0)
      await play(d, { frames: 120 })
    },
    // Spec style: one tweak per beat, each with a caption and spec marks on the control that changes.
    styles: {
      async spec(d) {
        d.caption('切片偏移 Slice Shift', 'one photo · cut into slices · slid apart')
        await step(d, 'Adjust')
        await workbench(d)
        await d.hold(1100)
        // Beat 1: push in on the control, mark it, change it, pull back to see the result.
        d.caption('切成同心环', 'cut  rows → rings')
        const cut = d.page.locator('#param-slice-cut')
        await d.focus(cut, 'detail')
        await d.mark(cut, 'cut  rows → rings')
        await d.hold(500)
        await choose(d, 'param-slice-cut', 'rings')
        await d.hold(300)
        await d.unmark()
        await workbench(d)
        await d.hold(1000)
        // Beat 2: the structural axis end to end. At the playhead's first frame this also keys the loop's start.
        d.caption('越往外，错得越开', 'shift  0 → 1')
        const shift = track(d, /^Shift$/)
        await d.mark(shift, 'shift  0 → 1')
        await d.drag(d.slider(/^Shift$/), [0, 1], { msPerStop: 1100, pause: 350 })
        await d.unmark()
        await d.hold(600)
        // Beat 3: end on motion, the default loop now swings shift 1 → 0 → 1.
        d.caption('4 秒循环', 'shift  1 → 0 → 1 · 4 s loop')
        await play(d, { frames: 120 })
      },
    },
  },
  {
    id: 'contour',
    setup: openTool('contour'),
    title: '等高线 Contour',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 3))
      await d.hold(700)
      await step(d, 'Source')
      await d.focus(d.page.locator('#tool-input-peaks'), 'close')
      await d.type(d.page.locator('#tool-input-peaks'), '山', 150)
      await workbench(d)
      await d.hold(800)
      await swing(d, 'Levels', 1, 0)
      await play(d, { frames: 120 })
    },
  },
  {
    id: 'sign-wall',
    setup: openTool('sign-wall'),
    title: '店招墙 Sign Wall',
    async run(d) {
      await d.hold(500)
      await step(d, 'Adjust')
      await d.click(preset(d, 2))
      await d.hold(700)
      await step(d, 'Source')
      await d.focus(d.page.locator('#tool-input-words'), 'close')
      await d.type(d.page.locator('#tool-input-words'), '椅子 木器', 150)
      await workbench(d)
      await d.hold(800)
      await play(d, { seed: true, frames: 120 })
    },
  },
  {
    id: 'region-pattern',
    setup: openTool('region-pattern'),
    title: '图案分区 Region Pattern',
    async run(d) {
      // Lantern preset: subject only, every region a glyph tile, so the typed character fills the picture.
      await d.hold(400)
      await step(d, 'Adjust')
      await d.click(preset(d, 2))
      await d.hold(600)
      await step(d, 'Source')
      await d.focus(d.page.locator('#tool-input-glyphs'), 'close')
      await d.type(d.page.locator('#tool-input-glyphs'), '福', 150)
      await workbench(d)
      await d.hold(300)
      // Regions is the structural axis: two big blocks open up into a ten-piece collage.
      await swing(d, 'Regions', 1, 0)
      await play(d, { frames: 120 })
    },
  },
  {
    // Micrographics is the one longer demo (about 30 s, asked for): a label sheet, Chinese type, density,
    // the HUD flavour with its Song display type, then the boot sequence typing the sheet out as the loop.
    id: 'micrographics',
    setup: openTool('micrographics'),
    title: '微图形 Micrographics',
    async run(d) {
      // The tool opens on its first preset, the lamp label sheet.
      await d.hold(500)
      await step(d, 'Source')
      const caption = d.page.locator('#tool-input-caption')
      await d.focus(caption, 'close')
      await d.type(caption, '台灯 A63', 150)
      await workbench(d)
      await d.hold(400)
      await step(d, 'Adjust')
      await workbench(d)
      // Chinese labels: 黑体 display type, a light-and-bold mono beside it.
      await choose(d, 'param-micro-script', 'zh')
      await d.hold(700)
      // Density: one cluster grows into four corners, a hero and a strip.
      await d.drag(d.slider(/^Density$/), [0.15, 1], { msPerStop: 700, pause: 200 })
      await d.hold(700)
      // The HUD flavour: dark screen, Song display Han, neon readouts.
      await choose(d, 'param-micro-flavor', 'hud')
      await choose(d, 'param-palette-preset', 'hud-phosphor')
      await d.hold(800)
      // End on the boot sequence: the sheet types itself out over the first half of the loop. Stop as it
      // completes, so the last frame (the cover) is the finished sheet, not the empty frame the loop returns to.
      await swing(d, 'Boot', 1, 0)
      await play(d, { frames: 62 })
    },
  },
  {
    // The UI opening of the Micrographics showcase (npm run demo:reel -- --intro): the editor as it is, no camera
    // move, a few presets and reshuffles, so the viewer sees a generator before the poster-only variations.
    id: 'micrographics-intro',
    setup: openTool('micrographics'),
    title: '微图形 Micrographics (UI intro)',
    async run(d) {
      await d.wide()
      await d.hold(700)
      await d.click(d.page.getByRole('button', { name: 'Shuffle' }).first())
      await d.hold(700)
      await d.click(preset(d, 2))
      await d.hold(900)
      await d.click(d.page.getByRole('button', { name: 'Shuffle' }).first())
      await d.hold(900)
    },
  },
  {
    // The photo input and the index: index preview loops, crop as a creative input, before / after.
    id: 'index-crop-compare',
    title: '目录 + 裁切 Index, Crop',
    async setup(page: Page, baseUrl: string) {
      needsToolPages()
      // Load the studio chunk first, so opening a tool on camera never flashes an empty frame.
      await page.goto(`${baseUrl}#tools`)
      await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 30_000 })
      await page.goto(`${baseUrl}#/tools-index`)
      await page.waitForSelector('.home__tools .home-tile', { timeout: 30_000 })
      // Fill the preview cache off camera, so hovering a row plays its loop at once.
      for (const name of ['Contour', 'Image Stretch', 'Sign Wall']) {
        const tile = page.locator('.home__tools .home-tile').filter({ hasText: name })
        await tile.hover()
        await tile.locator('.tool-preview[data-playing]').waitFor({ timeout: 120_000 })
      }
      await page.mouse.move(0, 0)
      await page.waitForTimeout(800)
    },
    async run(d) {
      const row = (name: string) => d.page.locator('.home__tools .home-tile').filter({ hasText: name })
      await d.hold(700)
      const contour = await row('Contour').boundingBox()
      if (contour) await d.moveTo(contour.x + contour.width * 0.35, contour.y + contour.height / 2, 700)
      await d.hold(1300)
      const stretch = await row('Image Stretch').boundingBox()
      if (stretch) await d.moveTo(stretch.x + stretch.width * 0.35, stretch.y + stretch.height / 2, 500)
      await d.click(d.page.getByRole('button', { name: 'Actions for Image Stretch' }))
      await d.click(d.page.getByRole('menuitem', { name: 'Open the tool page' }))
      await d.page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 30_000 })
      await step(d, 'Source')
      const crop = d.page.getByRole('button', { name: /Crop and mask/ })
      await d.focus(crop, 'medium')
      await d.click(crop)
      await choose(d, 'tool-input-subject-aspect', '1:1')
      await d.hold(300)
      await d.drag(d.slider(/Crop zoom/), [0, 0.4], { msPerStop: 650 })
      await d.hold(800)
      d.wide()
      await d.hold(1300)
      await d.click(d.page.getByRole('button', { name: /^Play$/ }))
      await d.hold(2800)
    },
  },
]
