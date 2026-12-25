import type { Locator, Page } from 'playwright'
import type { Director, Scene } from 'evertake'
import { MOTION } from '../../src/motion/tokens'
import type { AxisPage } from '../../src/page/types'
import boat from './pages/boat.axis.json' with { type: 'json' }
import bowl from './pages/bowl.axis.json' with { type: 'json' }
import call from './pages/photo.axis.json' with { type: 'json' }
import card from './pages/card.axis.json' with { type: 'json' }
import foil from './pages/foil.axis.json' with { type: 'json' }
import fold from './pages/fold.axis.json' with { type: 'json' }
import index from './pages/index.axis.json' with { type: 'json' }
import landing from './pages/landing.axis.json' with { type: 'json' }
import lines from './pages/lines.axis.json' with { type: 'json' }
import radio from './pages/radio.axis.json' with { type: 'json' }
import ridges from './pages/ridges.axis.json' with { type: 'json' }
import rope from './pages/rope.axis.json' with { type: 'json' }
import stairs from './pages/stairs.axis.json' with { type: 'json' }
import umbrella from './pages/umbrella.axis.json' with { type: 'json' }

/**
 * Posters made in the layout editor. Each scene starts on home, opens a page that has its type on the grid, and does
 * the rest by hand: the shape, the colours, the paper, the movement. The camera never moves: the whole window stays in
 * the picture, and the page keeps its size when a panel or the timeline opens beside it.
 */
const PAGES = { landing, stairs, rope, boat, umbrella, bowl, ridges } as unknown as Record<string, AxisPage>

/** Where the page stands in the window: clear of the open timeline, of a timeline with many rows, or of the settings at the right too. */
export const STAND = { wide: { zoom: 0.305, centre: 920 }, rows: { zoom: 0.262, centre: 920 }, settings: { zoom: 0.305, centre: 760 }, x: { zoom: 0.32, centre: 1000 }, zero: { zoom: 0.305, centre: 1000 } }

/** Keeps the pages in the browser, `first` the one changed last, and waits on home with the mouse parked. */
function home(first: string, room: keyof typeof STAND = 'wide') {
  return async (page: Page, baseUrl: string) => {
    await page.goto(baseUrl)
    const ids = [...Object.keys(PAGES).filter((id) => id !== first), first]
    await page.evaluate((kept) => {
      kept.forEach(({ id, page }, i) => localStorage.setItem(`axis-studio:page:${id}`, JSON.stringify({ made: i + 1, at: Date.now() - (kept.length - i) * 3_600_000, page })))
    }, ids.map((id) => ({ id, page: PAGES[id] })))
    // The editor draws a page's picture for the list once the page has rested; home then shows them all.
    for (const id of ids) {
      await page.goto(`${baseUrl}#/layout?page=${id}`)
      await page.reload()
      await page.waitForFunction((key) => localStorage.getItem(key), `axis-studio:page-picture:${id}`, { timeout: 60_000 })
    }
    await settled(page)
    const { zoom, centre } = STAND[room]
    await page.addInitScript(holdPage, { zoom, x: centre - (1600 * zoom) / 2, y: 110 })
    await page.goto(`${baseUrl}#/`)
    await page.reload()
    await page.locator('.home-tile__picture img').first().waitFor({ timeout: 60_000 })
    await page.waitForTimeout(2500)
    // Under its paper the page is hidden, and evertake leaves what is hidden out of a shot; see-through looks the same.
    await page.addStyleTag({ content: '.layout-canvas__art[data-covered] { visibility: visible; opacity: 0; }' })
    await page.mouse.move(0, 0)
  }
}

/** Starts in the editor for the X format, on `page`, with the paper's settings open at `control` or the graphics. */
function editor(id: string, sheet: unknown, control?: string) {
  return async (page: Page, baseUrl: string) => {
    await page.goto(baseUrl)
    await page.evaluate(([key, value]) => localStorage.setItem(`axis-studio:page:${key}`, JSON.stringify({ made: 1, at: Date.now(), page: value })), [id, sheet] as const)
    const { zoom, centre } = STAND.x
    await page.addInitScript(holdPage, { zoom, x: centre - (1600 * zoom) / 2, y: 110 })
    await page.goto(`${baseUrl}#/layout?page=${id}`)
    await page.reload()
    if (control) {
      await page.locator('.studio-rail').getByRole('button', { name: 'Paper', exact: true }).click()
      await page.getByRole('button', { name: control }).first().scrollIntoViewIfNeeded()
    }
    await settled(page)
    await page.waitForTimeout(2500)
    await page.addStyleTag({ content: '.layout-canvas__art[data-covered] { visibility: visible; opacity: 0; }' })
    await page.mouse.move(0, 0)
  }
}

/**
 * Runs in the page. The editor fits the page to the canvas each time the canvas changes, until someone zooms; so this
 * zooms and scrolls once, as a trackpad would, as soon as the page is there.
 */
export function holdPage({ zoom, x, y }: { zoom: number; x: number; y: number }) {
  function hold() {
    const svg = document.querySelector<SVGSVGElement>('.layout-canvas__svg')
    const at = svg?.getScreenCTM()
    if (svg && at && svg.clientWidth > 0) {
      if (Math.abs(at.a - zoom) < 0.001 && Math.abs(at.e - x) < 1 && Math.abs(at.f - y) < 1) return
      const wheel = (init: WheelEventInit) => svg.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: at.e, clientY: at.f, ...init }))
      wheel({ ctrlKey: true, deltaY: -100 * Math.log(zoom / at.a) })
      wheel({ deltaX: at.e - x, deltaY: at.f - y })
    }
    requestAnimationFrame(hold)
  }
  requestAnimationFrame(hold)
}

/** Opens a page from home and waits until it is drawn. */
async function open(d: Director, id: string) {
  await d.hold(500)
  await tap(d, d.page.locator(`.home-tile__link[href*="page=${id}"]`))
  await d.page.locator('[data-element]').first().waitFor({ state: 'attached', timeout: 60_000 })
  await settled(d.page)
  await d.hold(400)
}

export const settled = (page: Page) => page.waitForFunction(() => document.querySelector('.layout-status')?.textContent !== 'Rendering…' && !document.querySelector('.layout-canvas__waiting'), undefined, { timeout: 60_000 })

/** Canvas px to the window. */
export const onScreen = (d: Director, x: number, y: number) =>
  d.page.evaluate(
    ([x, y]) => {
      const at = new DOMPoint(x, y).matrixTransform(document.querySelector<SVGSVGElement>('.layout-canvas__svg')!.getScreenCTM()!)
      return { x: at.x, y: at.y }
    },
    [x, y],
  )
/** Clicks the page at a canvas point. */
async function pick(d: Director, x: number, y: number) {
  const at = await onScreen(d, x, y)
  await d.moveTo(at.x, at.y, 600)
  await d.press()
}
/** Drags on the page through canvas points, with `key` held. */
async function dragPage(d: Director, points: [number, number][], ms: number, key?: string) {
  const [from, ...rest] = await Promise.all(points.map(([x, y]) => onScreen(d, x, y)))
  await d.moveTo(from.x, from.y, 600)
  await d.page.mouse.down()
  if (key) await d.page.keyboard.down(key)
  for (const { x, y } of rest) await d.moveTo(x, y, ms / rest.length)
  await d.page.mouse.up()
  if (key) await d.page.keyboard.up(key)
}

/**
 * Clicks a control that is in view already. `d.click` would first scroll one near the window's edge towards the
 * middle, and a wheel over the canvas moves the page instead.
 */
export async function tap(d: Director, target: Locator, ms = 650) {
  await target.waitFor({ state: 'visible' })
  const box = (await target.boundingBox())!
  await d.moveTo(box.x + box.width / 2, box.y + box.height / 2, ms)
  await d.hold(ms / 6)
  await d.press()
}
/** Types over what a field holds. */
async function fill(d: Director, field: Locator, text: string, delay = 90) {
  await tap(d, field)
  await d.page.keyboard.press('ControlOrMeta+A')
  await d.animate(async () => {
    for (const char of text) {
      await d.page.keyboard.insertText(char)
      await d.page.waitForTimeout(delay)
    }
    return (text.length * delay) / 1000
  })
  await d.page.keyboard.press('Enter')
}
/** Presses the ruler at a place in the loop, 0 to 1. */
async function seek(d: Director, to: number) {
  const ruler = (await d.page.locator('.page-timeline__ruler').boundingBox())!
  await d.moveTo(ruler.x + Math.min(ruler.width * to, ruler.width - 1), ruler.y + ruler.height / 2, 650)
  await d.press()
}
/** Gives the chosen movement another curve. */
export async function curve(d: Director, name: string) {
  await tap(d, timeline(d).getByRole('button', { name: /^Curve/ }))
  await tap(d, d.page.locator('.curve-chooser__panel').getByRole('button', { name, exact: true }))
  await d.page.keyboard.press('Escape')
}
/** Scrolls the library until a control stands clear of its foot, as a wheel over it would. */
async function reveal(d: Director, control: Locator) {
  const box = (await control.boundingBox())!
  const over = box.y + box.height + 80 - d.page.viewportSize()!.height
  if (over <= 0) return
  await d.moveTo(240, 600, 500)
  for (let i = 0; i < 16; i += 1) {
    await d.page.mouse.wheel(0, over / 16)
    await d.hold(33)
  }
  await d.hold(200)
}
/** Drags along a slider through shares of its track. */
export async function slide(d: Director, slider: Locator, stops: number[], ms: number) {
  await reveal(d, slider)
  const box = (await slider.boundingBox())!
  await steady(d, stops.map((share) => ({ x: box.x + share * box.width, y: box.y + box.height / 2 })), ms)
}
/** Drags an element from the first canvas point through the others. */
async function carry(d: Director, points: [number, number][], ms: number) {
  await steady(d, await Promise.all(points.map(([x, y]) => onScreen(d, x, y))), ms)
}
/**
 * A drag that draws the page anew at every step: each step waits for it and the video plays them evenly. Filmed as
 * it comes, a slow drawing makes the drag stutter.
 */
async function steady(d: Director, [from, ...rest]: { x: number; y: number }[], ms: number, perSecond = 30) {
  await d.moveTo(from.x, from.y, 600)
  await d.page.mouse.down()
  const steps = Math.round((ms / 1000 / rest.length) * perSecond)
  await d.animate(() => slowly(d, async () => {
    let due = Date.now()
    let start = from
    for (const end of rest) {
      for (let step = 1; step <= steps; step += 1) {
        const way = MOTION.camera.ease.at(step / steps)
        const at = { x: start.x + (end.x - start.x) * way, y: start.y + (end.y - start.y) * way }
        await d.page.mouse.move(at.x, at.y)
        // The director goes on from where the drag leaves the cursor.
        Object.assign(d, at)
        due = Math.max(due + DRAWN, Date.now())
        await d.page.waitForTimeout(due - Date.now())
      }
      start = end
    }
    return (steps * rest.length) / perSecond
  }))
  await d.page.mouse.up()
}
/** Types over the words of a field that has the focus, a letter at a time, each drawn on the page before the next. */
export async function write(d: Director, text: string) {
  await d.page.keyboard.press('ControlOrMeta+A')
  await d.animate(async () => {
    for (const char of text) {
      await d.page.keyboard.insertText(char)
      await d.page.waitForTimeout(DRAWN)
    }
    return text.length * 0.11
  })
}
/** Real ms in which a page with its paper or fold is drawn whole, without a graphics card. */
const DRAWN = 900
/** Drags the right end of a bar on the timeline by `px`. */
async function stretch(d: Director, bar: Locator, px: number) {
  const box = (await bar.boundingBox())!
  const [x, y] = [box.x + box.width - 3, box.y + box.height / 2]
  await d.moveTo(x, y, 650)
  await d.page.mouse.down()
  await d.moveTo(x + px, y, 700)
  await d.page.mouse.up()
}
/** The corner of the chosen element, 0 the first and 7 the last, dragged to a canvas point off the grid. */
export async function corner(d: Director, handle: number, x: number, y: number) {
  const box = (await d.page.locator(`[data-handle="${handle}"]`).boundingBox())!
  const to = await onScreen(d, x, y)
  await d.moveTo(box.x + box.width / 2, box.y + box.height / 2, 600)
  await d.page.mouse.down()
  await d.page.keyboard.down('Alt')
  await d.moveTo(to.x, to.y, 700)
  await d.page.mouse.up()
  await d.page.keyboard.up('Alt')
}

export const library = (d: Director, name: string) => tap(d, d.page.locator('.studio-rail').getByRole('button', { name, exact: true }))
export const tile = (d: Director, name: string | RegExp) => d.page.locator('.library').getByRole('button', { name })
export const timeline = (d: Director) => d.page.locator('.page-timeline')
const bar = (d: Director, name: RegExp) => timeline(d).locator('.page-timeline__bar').and(d.page.getByRole('button', { name }))

/** Puts a shape from the library on the page; the rarer ones are behind "All". */
export async function shape(d: Director, name: string) {
  await tap(d, d.page.getByRole('button', { name: 'Shapes: All' }))
  await d.hold(200)
  // Another graphic may have a preset of the same name.
  await tap(d, d.page.getByRole('region', { name: 'Shapes', exact: true }).getByRole('button', { name, exact: true }))
  await d.hold(300)
}

/** Waits for a tool's picture, which a worker draws; the video cuts the wait short. */
async function printed(d: Director) {
  await d.page.waitForTimeout(300)
  await settled(d.page)
  await d.hold(500)
}
/** Looks something up in the library. */
export async function find(d: Director, words: string) {
  await tap(d, d.page.getByRole('searchbox', { name: 'Search graphics' }))
  await write(d, words)
  await d.hold(400)
}
/** Takes an option of a select. */
async function choose(d: Director, field: string, option: RegExp) {
  await tap(d, d.page.locator(field))
  await tap(d, d.page.getByRole('option', { name: option }))
  await drawn(d)
}
/** Lets go of what is chosen: a press beside the page. */
export async function rest(d: Director) {
  await pick(d, -160, 900)
  // With words open for typing, the first press only closes them.
  if (await d.page.locator('.context-bar__end').count()) await d.press()
}
/** Waits until the page is drawn with what was just set; the video cuts the wait short. */
export async function drawn(d: Director) {
  await d.page.waitForTimeout(3 * DRAWN)
  await d.hold(500)
}

/** Prints the page on a paper: the library shows it on all of them first. */
export async function paper(d: Director, name: string) {
  await library(d, 'Paper')
  await d.page.waitForFunction(() => [...document.querySelectorAll<HTMLCanvasElement>('.library-paper')].every(({ width }) => width !== 300), undefined, { timeout: 90_000 })
  await d.hold(300)
  if ((await tile(d, name).boundingBox())!.y > 800) await reveal(d, tile(d, name))
  await tap(d, tile(d, name))
  await d.page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached', timeout: 90_000 })
  await d.hold(600)
}

/** Wears the sheet, from the paper's settings further down the library. */
export async function used(d: Director) {
  // The library grows while its papers are drawn, which moves everything below them.
  await d.page.waitForFunction(() => [...document.querySelectorAll<HTMLCanvasElement>('.library-paper')].every(({ width }) => width !== 300), undefined, { timeout: 90_000 })
  await d.page.waitForTimeout(300)
  const wear = d.page.getByRole('switch', { name: 'Used' })
  await reveal(d, wear)
  await d.page.waitForTimeout(200)
  await tap(d, wear)
  await drawn(d)
}

async function colours(d: Director, name: RegExp) {
  await library(d, 'Colours')
  await d.click(tile(d, name))
  await d.hold(500)
}

/** Runs `film` with the page's clock slower, so that every frame of the paper is drawn; the video plays it at true speed. */
async function slowly<T>(d: Director, film: () => Promise<T>) {
  const scale = (by: number) => d.page.evaluate((k) => (window as unknown as { __demoTimeScale: (k: number) => void }).__demoTimeScale(k), by)
  await scale(SLOW)
  const result = await film()
  await scale(4)
  return result
}
/** How many times slower: a frame of 1/30 s then has 0.6 s to be drawn. evertake films at 4. */
const SLOW = 18

/** Waits while the running timeline goes `loops` rounds on, and returns how long that is at its real speed. */
async function rounds(d: Director, loops: number) {
  const seconds = Number.parseFloat((await d.page.locator('#page-timeline-seconds').textContent())!)
  const read = () => d.page.locator('.page-timeline__ruler').evaluate((ruler) => ({ frame: Number(ruler.getAttribute('aria-valuenow')), count: Number(ruler.getAttribute('aria-valuemax')) + 1 }))
  const { frame, count } = await read()
  let [previous, advanced] = [frame, 0]
  while (advanced < Math.round(count * loops)) {
    await d.page.waitForTimeout(30)
    const { frame: now } = await read()
    advanced += (now - previous + count) % count
    previous = now
  }
  return (advanced / count) * seconds
}

/** Plays `loops` rounds of the timeline at its real speed. The video ends on it, still playing: a stop would bring the marks back. */
export async function play(d: Director, loops = 1) {
  const toggle = timeline(d).getByRole('button', { name: /^(Play|Pause)$/ })
  const box = (await toggle.boundingBox())!
  await d.moveTo(box.x + box.width / 2, box.y + box.height / 2, 650)
  await d.animate(() => slowly(d, async () => {
    await d.press()
    return rounds(d, loops)
  }))
}

export const posterScenes: Scene[] = [
  {
    id: 'poster-landing',
    title: '落地之前 Before Landing',
    setup: home('landing', 'settings'),
    async run(d) {
      await open(d, 'landing')
      // A circle from the library, pulled out until it runs off the page: the type on it turns light by itself.
      await tap(d, tile(d, /^Circle$/))
      await d.hold(300)
      await corner(d, 0, 428, 352)
      await corner(d, 7, 1836, 1760)
      await d.hold(500)
      await colours(d, /^Pink & Black/)
      await paper(d, 'Screen print')
      // It drops in, from above the page.
      await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Drop', exact: true }))
      await seek(d, 0)
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await fill(d, d.page.locator('#layout-move-y'), '-1800')
      await d.hold(200)
      await curve(d, 'Bounce')
      await play(d, 1.3)
    },
  },
  {
    id: 'poster-stairs',
    title: '上楼请走左边 Keep Left Going Up',
    setup: home('stairs', 'rows'),
    async run(d) {
      await open(d, 'stairs')
      await pick(d, 700, 1560)
      // A copy, two columns along and two rows up, three times: a flight of stairs.
      for (let i = 0; i < 3; i += 1) {
        await tap(d, d.page.getByRole('button', { name: 'Duplicate' }))
        const [x, y] = [560 + 240 * i, 1660 - 245 * i]
        await dragPage(d, [[x, y], [x + 240, y - 245]], 600)
        await d.hold(150)
      }
      await d.hold(400)
      await paper(d, 'Photocopy')
      await tap(d, timeline(d).getByRole('button', { name: 'Everything enters in turn' }))
      // The timeline opens under the cursor, at the window's edge: up to the bar it drags next.
      const all = (await bar(d, /^Whole page: All entrances/).boundingBox())!
      await d.moveTo(all.x + all.width - 30, all.y + all.height / 2, 500)
      await d.animate(() => slowly(d, () => rounds(d, 0.55)))
      // One bar holds every entrance: pulled longer, the steps come later after each other.
      await stretch(d, bar(d, /^Whole page: All entrances/), 130)
      await d.hold(200)
      await seek(d, 0)
      // Ends on the finished flight, before the exits.
      await play(d, 0.76)
    },
  },
  {
    id: 'poster-rope',
    title: '五十米 Fifty Metres',
    setup: home('rope', 'settings'),
    async run(d) {
      await open(d, 'rope')
      // A line typed as ━●━●━, turned by its handle.
      await pick(d, 800, 1020)
      await d.hold(200)
      const turn = (degrees: number, reach: number): [number, number] => [800 + reach * Math.sin((degrees * Math.PI) / 180), 1020 - reach * Math.cos((degrees * Math.PI) / 180)]
      const box = (await d.page.locator('[data-handle="turn"] .layout-selection__handle').boundingBox())!
      const zoom = (await onScreen(d, 1, 0)).x - (await onScreen(d, 0, 0)).x
      const reach = ((await onScreen(d, 800, 1020)).y - box.y - box.height / 2) / zoom
      await dragPage(d, [turn(0, reach), turn(-38, reach + 260)], 1000, 'Shift')
      await d.hold(300)
      // One turn of the loop carries the rope on by two beads, so the end meets the start.
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await tap(d, d.page.getByRole('button', { name: 'Animate Shift', exact: true }))
      await seek(d, 1)
      await fill(d, d.page.locator('#layout-move-x'), '551')
      await fill(d, d.page.locator('#layout-move-y'), '-431')
      await curve(d, 'Linear')
      // The orange beads are a copy: it moves with the rope from the start.
      await tap(d, d.page.getByRole('button', { name: 'Duplicate' }))
      await tap(d, d.page.locator('.context-bar__words'))
      await d.hold(200)
      await d.page.keyboard.press('ControlOrMeta+A')
      await d.animate(async () => {
        for (const char of '● ● ● ● ● ● ●') {
          await d.page.keyboard.insertText(char)
          await d.page.waitForTimeout(60)
        }
        return 0.8
      })
      await d.page.keyboard.press('Escape')
      await fill(d, d.page.locator('#layout-tracking'), '1166')
      await tap(d, d.page.locator("#bar-color [data-value='accent']"))
      await d.hold(300)
      await paper(d, 'Risograph')
      await play(d, 1.2)
    },
  },
  {
    id: 'poster-boat',
    title: '末班船 Last Boat Out',
    setup: home('boat'),
    async run(d) {
      await open(d, 'boat')
      await shape(d, 'Sunset')
      await corner(d, 0, 560, 525)
      await corner(d, 7, 1600, 1370)
      await tap(d, d.page.locator("#bar-color-0 [data-value='accent']"))
      await d.hold(400)
      await paper(d, 'Wall poster')
      // Up over the water, and down again at the end of the loop.
      await tap(d, timeline(d).getByRole('button', { name: 'Exit', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
      await fill(d, d.page.locator('#page-timeline-distance-number'), '400')
      await stretch(d, bar(d, /^Sunset: Rise/), 120)
      await play(d, 1.35)
    },
  },
  {
    id: 'poster-umbrella',
    title: '今天没有人来 Nobody Came Today',
    setup: home('umbrella'),
    async run(d) {
      await open(d, 'umbrella')
      await shape(d, 'Umbrella')
      await corner(d, 0, 310, 390)
      await corner(d, 7, 1710, 1720)
      await d.hold(400)
      await paper(d, 'Newsprint')
      await tap(d, timeline(d).getByRole('button', { name: 'Exit', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Grow', exact: true }))
      await curve(d, 'Spring')
      await stretch(d, bar(d, /^Umbrella: Grow/), 60)
      await play(d, 1.35)
    },
  },
  {
    id: 'poster-bowl',
    title: '坏了再做 Break It, Make It Again',
    setup: home('bowl', 'settings'),
    async run(d) {
      await open(d, 'bowl')
      // One bowl in two halves; pulled apart, the crack opens.
      await dragPage(d, [[1300, 1130], [1380, 1253]], 900, 'Alt')
      await d.hold(400)
      await paper(d, 'Cotton')
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      // Each half comes from its own side.
      for (const [x, y, from] of [[1240, 1400, '1000'], [400, 1300, '-1000']] as const) {
        await pick(d, x, y)
        await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
        await tap(d, timeline(d).getByRole('button', { name: 'From left', exact: true }))
        await seek(d, 0)
        await fill(d, d.page.locator('#layout-move-x'), from)
      }
      await curve(d, 'Bounce')
      await play(d, 1.35)
    },
  },
  {
    id: 'poster-ridges',
    title: '五座山一个人 Five Hills, One Walker',
    setup: home('ridges'),
    async run(d) {
      await open(d, 'ridges')
      // The fourth hill.
      await shape(d, 'Triangle')
      await corner(d, 0, 284, 967)
      await corner(d, 7, 1796, 2060)
      await tap(d, d.page.locator("#bar-text-over [data-value='secondary']"))
      await d.hold(400)
      await paper(d, 'Folded map')
      // The map closes and opens.
      await tap(d, d.page.getByRole('switch', { name: 'Fold the page' }))
      await d.hold(500)
      await d.click(d.page.getByRole('button', { name: 'Open and close' }))
      await d.hold(300)
      // Ends on the open map.
      await play(d, 1.6)
    },
  },
  {
    id: 'fold',
    title: 'Folded sheet',
    // Starts on the open sheet: its headline is cut in two.
    setup: editor('fold', fold, 'Open and close'),
    async run(d) {
      const amount = d.page.locator('#layout-fold-amount')
      const thickness = d.page.locator('#layout-fold-thickness')
      await d.hold(500)
      // Closed, the two halves of the headline meet.
      await slide(d, amount, [0.01, 1], 1900)
      await d.hold(700)
      // A thicker sheet hides what is inside, a thinner one shows it.
      await slide(d, thickness, [0.26, 0.98, 0.02], 2800)
      await d.hold(400)
      await tap(d, d.page.getByRole('button', { name: 'Open and close' }))
      await play(d, 1.5)
    },
  },
  {
    id: 'make-radio',
    title: 'Slow Radio: words, paper, wear, tape, sticker',
    setup: editor('radio', radio),
    async run(d) {
      await pick(d, 300, 400)
      await tap(d, d.page.locator('.context-bar__words'))
      await write(d, 'Slow Radio')
      await d.hold(400)
      await rest(d)
      await library(d, 'Paper')
      await d.hold(500)
      await used(d)
      await slide(d, d.page.locator('#layout-wear-dirt'), [0.5, 0.12], 900)
      await slide(d, d.page.locator('#layout-wear-wear'), [0.5, 0.95], 900)
      await d.hold(300)
      await library(d, 'Graphics')
      await tap(d, d.page.getByRole('button', { name: 'Tape: All' }))
      await tap(d, tile(d, /^Black$/))
      await drawn(d)
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await fill(d, d.page.locator('#layout-rotate-number'), '38')
      await carry(d, [[800, 1000], [1478, 130]], 1000)
      await rest(d)
      await tap(d, tile(d, /^Label · Fragile/))
      await drawn(d)
      await tap(d, d.page.locator('#tool-input-words'))
      await write(d, 'SIDE A')
      await tap(d, d.page.locator('#param-sticker-color'))
      await tap(d, d.page.getByRole('option', { name: /^(Dark|Ink)/ }))
      await drawn(d)
      await carry(d, [[800, 1000], [1290, 1110]], 1000)
      await rest(d)
      await d.hold(900)
    },
  },
  {
    id: 'make-lines',
    title: 'Read Between The Lines: a translucent sheet and a film',
    setup: editor('lines', lines),
    async run(d) {
      await d.hold(300)
      await d.click(tile(d, 'Follow the page'))
      await drawn(d)
      await carry(d, [[800, 1000], [620, 760], [1010, 1240]], 2200)
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await tap(d, d.page.locator('#tool-input-title'))
      await write(d, 'Errata')
      await d.hold(300)
      await tap(d, d.page.getByRole('button', { name: 'Thick', exact: true }))
      await drawn(d)
      await library(d, 'Paper')
      await rest(d)
      await d.click(tile(d, 'Crumpled'))
      await drawn(d)
      await carry(d, [[1010, 1240], [760, 1130]], 1300)
      await d.hold(900)
    },
  },
  {
    id: 'make-index',
    title: 'Index: a headline that is changed on a folded sheet',
    setup: editor('index', index, 'None'),
    async run(d) {
      await d.hold(300)
      await used(d)
      await slide(d, d.page.locator('#layout-wear-dirt'), [0.5, 0.12], 900)
      await slide(d, d.page.locator('#layout-fold-amount'), [0.01, 1], 1700)
      await d.hold(600)
      // Chosen, the sheet lies open; both halves of the headline take the new word.
      await pick(d, 640, 760)
      await tap(d, d.page.locator('.context-bar__words'))
      await write(d, 'Atlas')
      await d.hold(400)
      await rest(d)
      await drawn(d)
      await d.hold(500)
      await d.click(d.page.getByRole('button', { name: 'Open and close' }))
      await play(d, 1.5)
    },
  },
  {
    id: 'tool-foil',
    title: '只写一个字 One Character: gold foil under a moving light',
    setup: editor('foil', foil),
    async run(d) {
      await d.hold(400)
      await pick(d, 740, 1300)
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await d.hold(200)
      await tap(d, d.page.getByRole('button', { name: 'Holo foil', exact: true }))
      await drawn(d)
      await tap(d, d.page.getByRole('button', { name: 'Foil', exact: true }))
      await drawn(d)
      await slide(d, d.page.locator('#layout-finish-relief'), [0.65, 0.98], 1000)
      await slide(d, d.page.locator('#layout-light'), [0.5, 0.1, 0.9], 2000)
      await tap(d, d.page.getByRole('button', { name: 'Sweep the light' }))
      await d.hold(300)
      await paper(d, 'Xuan paper')
      await rest(d)
      await play(d, 1)
    },
  },
  {
    id: 'tool-card',
    title: '裁一次量两次 Cut Once: a card cut by chance, laid over the type',
    setup: editor('card', card),
    async run(d) {
      await d.hold(400)
      await find(d, 'cut card')
      await tap(d, tile(d, /Free cut/))
      await drawn(d)
      for (let i = 0; i < 3; i += 1) {
        await tap(d, d.page.locator('.context-bar').getByRole('button', { name: 'Shuffle' }))
        await drawn(d)
      }
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      await choose(d, '#param-card-color', /Black/)
      await tap(d, d.page.getByRole('button', { name: 'Smooth card' }))
      await drawn(d)
      await slide(d, d.page.locator('#param-card-clear'), [0.6, 0.15, 0.4], 1800)
      // Down through the layers until the small type lies on the card.
      await library(d, 'Layers')
      for (let i = 0; i < 4; i += 1) {
        await tap(d, d.page.getByRole('button', { name: 'Send backward' }))
        await d.hold(200)
      }
      await d.hold(400)
      await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Drop', exact: true }))
      await curve(d, 'Bounce')
      await rest(d)
      await play(d, 0.6)
    },
  },
  {
    id: 'tool-photo',
    title: '没人接 No Answer: a photo printed into the poster',
    setup: editor('photo', call),
    async run(d) {
      await d.hold(400)
      await library(d, 'Photos')
      await d.click(tile(d, /Phone off the hook/))
      await drawn(d)
      await corner(d, 0, 930, -6)
      await corner(d, 7, 1550, 1230)
      await d.hold(300)
      // The same photo, now as ink, in one way of printing after another.
      await library(d, 'Graphics')
      await find(d, 'photo print')
      await tap(d, tile(d, /Stipple/))
      await printed(d)
      await tap(d, d.page.getByRole('button', { name: 'All settings' }))
      for (const way of [/Coarse dots/, /Photocopy/]) {
        await choose(d, '#param-print-method', way)
        await settled(d.page)
        await d.hold(200)
      }
      await library(d, 'Paper')
      await used(d)
      await slide(d, d.page.locator('#layout-wear-wear'), [0.5, 0.22], 1000)
      // The phone falls into the picture.
      await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }))
      await tap(d, timeline(d).getByRole('button', { name: 'Drop', exact: true }))
      await rest(d)
      await play(d, 0.6)
    },
  },
]
