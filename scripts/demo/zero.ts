import type { Page } from 'playwright'
import type { Director, Scene } from 'evertake'
import type { AxisPage } from '../../src/page/types'
import type { FaceName } from '../../src/tools/layout/face'
import { familyOf } from '../../src/layout-editor/families'
import { en } from '../../src/i18n/messages/en'
import { corner, drawn, find, holdPage, library, onScreen, paper, play, rest, settled, shape, slide, STAND, tap, tile, timeline, used } from './posters'
import call from './zero/call.axis.json' with { type: 'json' }
import drum from './zero/drum.axis.json' with { type: 'json' }
import land from './zero/land.axis.json' with { type: 'json' }
import stairs from './zero/stairs.axis.json' with { type: 'json' }
import swim from './zero/swim.axis.json' with { type: 'json' }

/**
 * Posters made from nothing: home, a blank page, then every word typed, set and put in its place by hand. The finished
 * page is in ./zero; its words, faces, sizes and places are what the hand goes by, so the poster is changed there.
 */
interface Box { x: number; y: number; w: number; h: number }
type Words = { id: string; text: string; face: FaceName; size: number; leading: number; tracking: number; color: 'ink' | 'accent' | 'secondary' | 'background'; vertical?: boolean }

/** Where each element's ink is on the page, canvas px. */
const inkBoxes = (page: Page) =>
  page.evaluate(() => {
    const back = document.querySelector<SVGSVGElement>('.layout-canvas__svg')!.getScreenCTM()!.inverse()
    return Object.fromEntries(
      [...document.querySelectorAll('.layout-canvas__svg [data-element]')].map((element) => {
        const box = element.getBoundingClientRect()
        const from = new DOMPoint(box.left, box.top).matrixTransform(back)
        return [element.getAttribute('data-element')!, { x: from.x, y: from.y, w: box.width * back.a, h: box.height * back.d }]
      }),
    )
  }) as Promise<Record<string, Box>>

/** The same hand, quicker: a whole poster is many small steps. */
const brisk = (d: Director) =>
  new Proxy(d, {
    get(hand, key) {
      if (key === 'moveTo') return (x: number, y: number, ms = 500) => hand.moveTo(x, y, ms * BRISK)
      if (key === 'hold') return (ms: number) => hand.hold(ms * BRISK)
      const value = Reflect.get(hand, key, hand) as unknown
      return typeof value === 'function' ? (value.bind(hand) as unknown) : value
    },
  })
const BRISK = 0.7

/** One poster being made: the finished page, and where its ink stands. */
class Making {
  private boxes: Record<string, Box> = {}
  constructor(private readonly sheet: AxisPage) {}

  /** Measures the finished page, then waits on home with nothing kept. */
  setup = async (page: Page, baseUrl: string) => {
    const { zoom, centre } = STAND.zero
    await page.addInitScript(holdPage, { zoom, x: centre - (1600 * zoom) / 2, y: 106 })
    await page.goto(baseUrl)
    await page.evaluate((value) => localStorage.setItem('axis-studio:page:done', JSON.stringify({ made: 1, at: Date.now(), page: value })), this.sheet)
    await page.goto(`${baseUrl}#/layout?page=done`)
    await page.reload()
    await page.locator('[data-element]').first().waitFor({ state: 'attached', timeout: 60_000 })
    await settled(page)
    await page.waitForTimeout(2500)
    this.boxes = await inkBoxes(page)
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('axis-studio:page')).forEach((key) => localStorage.removeItem(key)))
    await page.goto(`${baseUrl}#/`)
    await page.reload()
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('axis-studio:page')).forEach((key) => localStorage.removeItem(key)))
    await page.reload()
    await page.getByText('Blank page').first().waitFor()
    await page.waitForTimeout(2500)
    await page.addStyleTag({ content: '.layout-canvas__art[data-covered] { visibility: visible; opacity: 0; }' })
    await page.mouse.move(0, 0)
  }

  /** A blank page, in its colours; without any it keeps the white it starts with. */
  async begin(d: Director, colours?: string) {
    await d.hold(500)
    await tap(d, d.page.getByText('Blank page').first())
    await d.page.locator('.layout-canvas__svg').waitFor()
    await d.hold(500)
    if (!colours) return
    await library(d, 'Colours')
    await d.click(tile(d, new RegExp(`^${colours}`)))
    await d.hold(300)
  }

  /** The newest element, chosen as it is, taken to where the finished page has `id`. */
  async place(d: Director, id: string) {
    const all = Object.entries(await inkBoxes(d.page))
    const [, now] = all[all.length - 1]
    const to = this.boxes[id]
    // A narrow column has a handle of its frame over it: it is held where there is none.
    const handles = await d.page.locator('[data-handle]').evaluateAll((all) => all.map((handle) => handle.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })))
    const holds = await Promise.all([0.5, 0.3, 0.7, 0.15, 0.85].map((part) => onScreen(d, now.x + now.w / 2, now.y + now.h * part)))
    const clear = (at: { x: number; y: number }) => Math.min(...handles.map(({ x, y }) => Math.hypot(at.x - x, at.y - y)))
    const a = holds.find((at) => clear(at) > 16) ?? holds.reduce((best, at) => (clear(at) > clear(best) ? at : best))
    const by = { x: (to.x - now.x) * STAND.zero.zoom, y: (to.y - now.y) * STAND.zero.zoom }
    const b = { x: a.x + by.x, y: a.y + by.y }
    await d.moveTo(a.x, a.y, QUICK)
    await d.page.mouse.down()
    await d.page.keyboard.down('Alt')
    await d.moveTo(b.x, b.y, 380)
    await d.page.mouse.up()
    await d.page.keyboard.up('Alt')
  }

  /** Upright words run down as far as their frame goes. */
  private async taller(d: Director, h: number) {
    const [first, last] = await Promise.all([0, 7].map(async (n) => (await d.page.locator(`[data-handle="${n}"]`).boundingBox())!))
    const { zoom } = STAND.zero
    const at = await onScreen(d, 0, 0)
    await corner(d, 7, (last.x + last.width / 2 - at.x) / zoom, (first.y + first.height / 2 - at.y) / zoom + h)
  }

  /** Words wider than the frame they came in would break: its last corner is pulled out until they stand as they should. */
  private async wider(d: Director, id: string) {
    const [first, last] = await Promise.all([0, 7].map(async (n) => (await d.page.locator(`[data-handle="${n}"]`).boundingBox())!))
    const { zoom } = STAND.zero
    const need = this.boxes[id].w + 60
    if ((last.x - first.x) / zoom >= need) return
    const at = await onScreen(d, 0, 0)
    await corner(d, 7, (first.x + first.width / 2 - at.x) / zoom + need, (last.y + last.height / 2 - at.y) / zoom)
  }

  /** The newest picture or shape, pulled by two corners to where the finished page has `id`. */
  async size(d: Director, id: string) {
    const { frame } = this.sheet.elements.find((element) => element.id === id) as { frame?: Box }
    const { x, y, w, h } = frame ?? this.boxes[id]
    // A corner stops short of the one across from it: where the picture goes past its far edge, that edge leads.
    const far = (await d.page.locator('[data-handle="7"]').boundingBox())!
    const { zoom } = STAND.zero
    const at = await onScreen(d, 0, 0)
    const right = (far.x + far.width / 2 - at.x) / zoom
    if (x > right - 160) await corner(d, 7, x + w, (far.y + far.height / 2 - at.y) / zoom)
    await corner(d, 0, x, y)
    await corner(d, 7, x + w, y + h)
  }

  /** Gives the element that stands at `id` its way in; `down` is how far down it is pressed, where nothing lies on it. */
  async enters(d: Director, id: string, way: string, down = 0.5) {
    const { x, y, w, h } = this.boxes[id]
    const at = await onScreen(d, x + w / 2, y + h * down)
    await d.moveTo(at.x, at.y, 450)
    await d.press()
    await tap(d, timeline(d).getByRole('button', { name: 'Entrance', exact: true }), QUICK)
    await tap(d, timeline(d).getByRole('button', { name: way, exact: true }), QUICK)
    await d.hold(200)
  }

  /** Types one of the finished page's texts, in a style from the library or over a copy of the text before it. */
  async say(d: Director, id: string, from: 'Sans title' | 'Subtitle' | 'Body' | 'copy') {
    const words = this.sheet.elements.find((element) => element.id === id) as unknown as Words
    const { page } = d
    if (from === 'copy') await page.keyboard.press('ControlOrMeta+D')
    else await tap(d, tile(d, from), QUICK)
    await d.hold(120)
    // A text from the library opens its words by itself; a copy does not.
    if (from === 'copy') await tap(d, page.locator('.context-bar__words'), QUICK)
    await page.locator('#layout-text').waitFor()
    await d.animate(async () => {
      const step = Math.max(1, Math.ceil(words.text.length / 14))
      for (let i = 0; i < words.text.length; i += step) {
        await page.keyboard.insertText(words.text.slice(i, i + step))
        await page.waitForTimeout(120)
      }
      return Math.min(0.7, words.text.length * 0.07)
    })
    await page.keyboard.press('Escape')
    await page.locator('#layout-text').waitFor({ state: 'detached' })
    const settings = page.getByRole('button', { name: 'All settings' })
    if ((await settings.getAttribute('aria-pressed')) !== 'true') await tap(d, settings, QUICK)
    await this.set(d, words)
    if (words.vertical && from !== 'copy') await this.taller(d, 1100)
    if (!words.vertical) await this.wider(d, id)
    // The words are drawn again a moment after they are typed; until then their box is the old one.
    await settled(page)
    await this.place(d, id)
  }

  /** Sets what differs from what the text has: typeface, weight, colour and numbers. */
  private async set(d: Director, words: Words) {
    const { page } = d
    const now = familyOf(words.face)
    const name = now.family.name ?? (en as Record<string, string>)[`page.family.${now.family.id}`]
    const chooser = page.locator('#layout-face')
    if (!(await chooser.getAttribute('aria-label'))?.endsWith(`: ${name}`)) {
      await tap(d, chooser, QUICK)
      const option = page.locator('.chooser__panel').getByRole('button', { name, exact: true })
      await option.scrollIntoViewIfNeeded()
      await tap(d, option, QUICK)
    }
    const weight = page.locator('#layout-weight').getByRole('button', { name: new RegExp(`^${now.weight}$`, 'i') })
    if ((await weight.count()) && (await weight.getAttribute('aria-pressed')) !== 'true') await tap(d, weight, QUICK)
    if (words.vertical && !(await page.locator('#layout-vertical').isChecked())) await tap(d, page.getByRole('switch', { name: 'Vertical' }), QUICK)
    for (const field of ['size', 'leading', 'tracking'] as const) {
      const input = page.locator(`#layout-${field}`)
      if (Math.abs(Number(await input.inputValue()) - words[field]) < 0.001) continue
      await tap(d, input, QUICK)
      await page.keyboard.press('ControlOrMeta+A')
      await page.keyboard.insertText(String(words[field]))
      await page.keyboard.press('Enter')
      await d.hold(80)
    }
    const colour = page.locator(`#layout-color [data-value="${words.color}"]`)
    if ((await colour.getAttribute('aria-pressed')) !== 'true') await tap(d, colour, QUICK)
  }
}

/** Ms the hand takes from one control to the next. */
const QUICK = 260

const before = new Making(land as unknown as AxisPage)
const answer = new Making(call as unknown as AxisPage)
const metres = new Making(swim as unknown as AxisPage)
const mouth = new Making(drum as unknown as AxisPage)
const climb = new Making(stairs as unknown as AxisPage)

/** Prints a photo of the library on the page, where the finished page has it. */
async function print(d: Director, poster: Making, preset: RegExp) {
  await library(d, 'Graphics')
  await rest(d)
  await find(d, 'photo print')
  await tap(d, tile(d, preset))
  await settled(d.page)
  await poster.size(d, 'photo')
  await tap(d, d.page.getByRole('button', { name: 'Fill and crop' }), QUICK)
  await settled(d.page)
}

export const zeroScenes: Scene[] = [
  {
    id: 'zero-landing',
    title: '落地之前 Before Landing, from a blank page',
    setup: before.setup,
    async run(hand) {
      const d = brisk(hand)
      await before.begin(d, 'Pink & Black')
      await library(d, 'Graphics')
      await shape(d, 'Block')
      await before.size(d, 'b1')
      await d.page.keyboard.press('ControlOrMeta+D')
      await d.hold(150)
      await before.place(d, 'b2')
      await library(d, 'Text')
      await before.say(d, 't1', 'Sans title')
      await before.say(d, 't2', 'copy')
      await library(d, 'Graphics')
      await rest(d)
      await find(d, 'photo print')
      await tap(d, tile(d, /Stipple/))
      await settled(d.page)
      await before.size(d, 'photo')
      await library(d, 'Text')
      await before.say(d, 'v1', 'Sans title')
      await before.say(d, 'v2', 'copy')
      await before.say(d, 'v3', 'copy')
      await before.say(d, 'en', 'Sans title')
      await before.say(d, 'days', 'copy')
      await before.say(d, 'late', 'Body')
      await before.say(d, 'crew', 'copy')
      await rest(d)
      await paper(d, 'Wall poster')
      await before.enters(d, 'photo', 'From left')
      await before.enters(d, 't2', 'Drop')
      await rest(d)
      await play(hand, 0.6)
    },
  },
  {
    id: 'zero-answer',
    title: '没人接 No Answer, from a blank page',
    setup: answer.setup,
    async run(hand) {
      const d = brisk(hand)
      await answer.begin(d, 'Orange & Black')
      await library(d, 'Text')
      await answer.say(d, 'no', 'Sans title')
      await answer.say(d, 'answer', 'copy')
      await answer.say(d, 'zh', 'Sans title')
      await library(d, 'Photos')
      await rest(d)
      await d.click(tile(d, /Phone off the hook/))
      await settled(d.page)
      await answer.size(d, 'photo')
      await library(d, 'Text')
      await answer.say(d, 'when', 'Sans title')
      await answer.say(d, 'till', 'copy')
      await answer.say(d, 'what', 'Subtitle')
      await answer.say(d, 'note', 'Body')
      for (const id of ['n', 'zhs', 'ens', 'mins']) await answer.say(d, id, 'copy')
      await answer.say(d, 'who', 'Subtitle')
      await answer.say(d, 'by', 'copy')
      await rest(d)
      await library(d, 'Paper')
      await used(d)
      // Worn at the edges and the folds, with the small type still there to read.
      await slide(d, d.page.locator('#layout-wear-wear'), [0.5, 0.22], 900)
      await answer.enters(d, 'photo', 'Drop')
      await answer.enters(d, 'answer', 'Rise')
      await rest(d)
      await play(hand, 0.6)
    },
  },
  {
    id: 'zero-metres',
    title: '五十米 Fifty Metres, from a blank page',
    setup: metres.setup,
    async run(hand) {
      const d = brisk(hand)
      await metres.begin(d, 'Cream & Blue')
      await library(d, 'Text')
      await metres.say(d, 'title', 'Sans title')
      await print(d, metres, /Riso · Swimmer/)
      await library(d, 'Text')
      await metres.say(d, 'zh', 'Sans title')
      await metres.say(d, 'slow', 'Subtitle')
      await metres.say(d, 'time', 'Sans title')
      await metres.say(d, 'rules', 'Body')
      for (const id of ['lane1', 'lane2', 'lane3', 'lane4', 'day', 'last', 'any']) await metres.say(d, id, 'copy')
      await rest(d)
      await paper(d, 'Risograph')
      await metres.enters(d, 'zh', 'Drop')
      await metres.enters(d, 'time', 'Rise')
      await rest(d)
      await play(hand, 0.6)
    },
  },
  {
    id: 'zero-mouth',
    title: '咚咚锵 Learn It by Mouth, from a blank page',
    setup: mouth.setup,
    async run(hand) {
      const d = brisk(hand)
      await mouth.begin(d, 'Magenta & Black')
      await library(d, 'Text')
      await mouth.say(d, 'title', 'Sans title')
      await mouth.say(d, 'dong', 'Sans title')
      await mouth.say(d, 'd3', 'copy')
      await mouth.say(d, 'about', 'Subtitle')
      for (const id of ['n1', 'n2', 'n4']) await mouth.say(d, id, 'copy')
      await mouth.say(d, 'when', 'Body')
      await mouth.say(d, 'then', 'Subtitle')
      // The gongs come last: every change under foil takes a moment to draw.
      await mouth.say(d, 'q1', 'Sans title')
      await tap(d, d.page.getByRole('button', { name: 'Foil', exact: true }), QUICK)
      await drawn(d)
      await slide(d, d.page.locator('#layout-finish-relief'), [0.35, 0.75], 900)
      // From the slider the keys would not reach the page.
      await d.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      for (const id of ['q3', 'q5', 'q4']) await mouth.say(d, id, 'copy')
      await mouth.enters(d, 'dong', 'Drop')
      await mouth.enters(d, 'q1', 'Grow', 0.2)
      await rest(d)
      await play(hand, 0.6)
    },
  },
  {
    id: 'zero-stairs',
    title: '上楼请走左边 Keep Left Going Up, from a blank page',
    setup: climb.setup,
    async run(hand) {
      const d = brisk(hand)
      await climb.begin(d)
      await shape(d, 'Stairs')
      await climb.size(d, 'steps')
      await library(d, 'Text')
      await climb.say(d, 'f2', 'Subtitle')
      for (const id of ['f3', 'f4', 'f5', 'f6']) await climb.say(d, id, 'copy')
      await climb.say(d, 'steps2', 'Sans title')
      await climb.say(d, 'zh', 'Sans title')
      await climb.say(d, 'en', 'Sans title')
      await print(d, climb, /Photocopy · Stair/)
      await library(d, 'Text')
      await climb.say(d, 'what', 'Body')
      await climb.say(d, 'lift', 'copy')
      await rest(d)
      await paper(d, 'Blueprint')
      await climb.enters(d, 'steps', 'Rise', 0.42)
      await climb.enters(d, 'photo', 'From left')
      await rest(d)
      await play(hand, 0.6)
    },
  },
]
