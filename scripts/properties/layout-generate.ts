import { kindsOf, titleLines } from '../../src/layout-editor/denseWords'
import { removeElement } from '../../src/layout-editor/document'
import { BODY_GAP, GENERATE_FACES, generateFaces, generateLayout, pixelOccupancy, readLayoutFrom, type Pixels } from '../../src/layout-editor/generate'
import { generateSeries } from '../../src/layout-editor/series'
import { composePage, inkBounds, type Layer, type Picture } from '../../src/page/render'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage, ResolvedPage } from '../../src/page/types'
import { tools } from '../../src/tools'
import { loadFaces } from '../../src/tools/layout/face'
import { AROUND } from '../../src/tools/layout/type/picture'
import { loadPhrases } from '../../src/tools/layout/phrases'
import { RATIO_SIZES } from '../../src/tools/ratios'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * "Generate" in the layout editor, over generated words, pictures and locks. The picture is a synthetic one: a
 * box of ink with a stem, so its place on the page is known to the pixel.
 */

const GROUND = '#ffffff'
const TITLES = ['一盏灯\n的重量', '夜读', '睡不着的城市', '城市里的无名灯火', 'The Weight\nof a Lamp', 'Echo']
const BODY = '灯不只照亮房间，也决定房间从哪里开始变暗。这次展出十二盏灯，每一盏都由字组成。'

/** Short lines, which the arrangements with the type round the picture set in their own blocks. */
const LINES = ['十二盏灯', '每晚六点亮', '不收门票']

const share = fc.double({ min: 0, max: 1, noNaN: true })
const input = fc.record({
  title: fc.constantFrom(...TITLES),
  subtitle: fc.constantFrom('', 'Lights of the City', '十二盏灯'),
  meta: fc.constantFrom('', '上海 · 2026.12.24', '灯具展 · 2026.12.24 · 南岸旧仓库', '灯具展 · 南岸旧仓库 · 周一闭馆 · 免费 · 需预约 · 2026.12.24 · 三号厅 · 二层'),
  body: fc.constantFrom('', BODY, LINES.join('\n')),
  canvas: fc.constantFrom('4:5' as const, '3:4' as const, '1:1' as const, '9:16' as const),
  margin: fc.constantFrom(64, 96, 128),
  /** The picture's ink: left, top, width and height as shares. */
  ink: fc.tuple(share, share, share, share),
  picture: fc.boolean(),
  lock: fc.constantFrom('none', 'picture', 'note'),
  pick: fc.integer({ min: 1, max: 30 }),
})

/** Found by this property: a sentence of running text stood as one long line in a block of short ones, 16 px under the small text. */
const SENTENCE = { title: TITLES[0], subtitle: 'Lights of the City', meta: '灯具展 · 2026.12.24 · 南岸旧仓库', body: BODY, canvas: '4:5' as const, margin: 64, ink: [0, 0, 0, 0] as [number, number, number, number], picture: true, lock: 'none', pick: 7 }

const SERIES_TEXTS = [
  ['末班船', 'Last Boat Out', '露天放映 · 5.14 · 七号码头'],
  ['落地之前', 'Before Landing', '现代舞 · 9.10 · 南站旧候车厅'],
  ['活水', 'Running Water', '水墨动画展 · 4.3 · 河下街'],
  ['五座山一个人', 'Five Hills, One Walker', '徒步摄影展 · 10.01 · 半山邮局'],
  ['今天没有人来', 'Nobody Came Today', '短篇小说朗读 · 12.22 · 书报亭'],
]
const seriesInput = fc.record({
  texts: fc.shuffledSubarray(SERIES_TEXTS, { minLength: 2, maxLength: 4 }),
  canvas: fc.constantFrom('4:5' as const, '3:4' as const, '1:1' as const, '9:16' as const),
  margin: fc.constantFrom(64, 96, 128),
  ink: fc.array(fc.tuple(share, share, share, share), { minLength: 4, maxLength: 4 }),
  picture: fc.boolean(),
})

/** One series of type and one with pictures in every run: a dozen random ones can miss either, and with it its arrangements. */
const SERIES = [false, true].map((picture) => ({ texts: SERIES_TEXTS.slice(0, 2), canvas: '4:5' as const, margin: 96, ink: Array(4).fill([0.5, 0.5, 0, 1]) as [number, number, number, number][], picture }))

/** Rows of each kind the chart tells apart: amounts, times, and words alone. */
const ROWS = {
  amounts: 'Ines  12 min\nTobias  19 min\n* Heron  97 min\nLeo  8 min\nJudge  3 min',
  times: '揉面  22:00-22:40  手要凉\n第一次发  22:40-0:10  可以聊天\n* 包黄油  0:10-2:00  最难的一步\n进炉  5:20-6:30  天亮就能吃',
  words: 'Bench  Patient  Trouble\n1  Tin walker  Lost its key\n2  Drum bear  Only drums left\n* 3  Old No. 7  Says it is fine\n4  Blue train  Afraid of tunnels',
}
const NOTES = ['The rules\nOne foot down, the other wherever you like. Wobbling is allowed.', '要带什么\n一条围裙，和一个可以明天再回的消息。', 'Bring\nDry socks, a flask, and somebody patient to hold the watch.']
const denseInput = fc.record({
  title: fc.constantFrom('Stand\nStill', '慢慢\n发开', 'Tired\nRobots', 'Slow Lane', '150 SUMMERS', 'ChatGPT时代', '2026 新年', 'MOON 夜读'),
  subtitle: fc.constantFrom('A repair night for toys', '一只可颂要花一整夜', 'Everything made from one fallen oak'),
  meta: fc.constantFrom('7 March · Sunday, from 06:30 · Mill weir', '1 月 17 日 · 周日 22:00 到天亮 · 旧锅炉房 · 每人 38 元'),
  notes: fc.shuffledSubarray(NOTES, { minLength: 1 }),
  rows: fc.constantFrom(...(Object.keys(ROWS) as (keyof typeof ROWS)[])),
  canvas: fc.constantFrom('4:5' as const, '3:4' as const, '9:16' as const),
  margin: fc.constantFrom(64, 96),
  ink: fc.tuple(share, share, share, share),
  picture: fc.boolean(),
  pieces: fc.integer({ min: 0, max: 2 }),
  /** Where the rows come from: a Data Chart on the page, the layout's own words, or nowhere. */
  from: fc.constantFrom('chart' as const, 'typed' as const, 'none' as const),
  pick: fc.integer({ min: 1, max: 24 }),
})

function picture([x, y, w, h]: [number, number, number, number]): { picture: Picture; pixels: Pixels } {
  const [width, height] = [400, 500]
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const [iw, ih] = [60 + Math.round(w * 300), 80 + Math.round(h * 380)]
  const [left, top] = [Math.round(x * (width - iw)), Math.round(y * (height - ih))]
  for (let r = top; r < top + ih; r += 1) {
    // The lower half is a stem, a third as wide.
    const inset = r > top + ih / 2 ? Math.round(iw / 3) : 0
    for (let c = left + inset; c < left + iw - inset; c += 1) data.set([20, 20, 20, 255], (r * width + c) * 4)
  }
  return { picture: { svg: '', width, height, background: GROUND, ink: inkBounds(data, width, height, GROUND)! }, pixels: { data, width, height, background: GROUND } }
}

const read = (page: AxisPage): ResolvedPage => {
  const result = resolvePage(page, tools)
  assert('elements' in result && !result.issues.length, `the page has issues: ${JSON.stringify(result.issues)}`)
  return result as ResolvedPage
}
const apart = (a: Layer['box'], b: Layer['box'], gap: number) => a.x >= b.x + b.w + gap || b.x >= a.x + a.w + gap || a.y >= b.y + b.h + gap || b.y >= a.y + a.h + gap

export const properties: Property[] = [
  {
    name: 'dense words: rows are bars only when they count one thing, and a short Chinese title never leaves one character to a line',
    fix: 'three days, one week and one month were drawn as bars of 3, 1 and 1, the hours a show starts at as amounts, and a title broke after its first character',
    async check() {
      await loadPhrases(readToolAsset)
      const unit = fc.constantFrom('km', 'days', 'week', 'months', 'kg', '小时', '岁')
      holds(fc.record({ units: fc.array(unit, { minLength: 2, maxLength: 6 }), numbers: fc.array(fc.integer({ min: 2, max: 60 }), { minLength: 6, maxLength: 6 }) }), 60, ({ units, numbers }) => {
        const bars = kindsOf(units.map((one, i) => `Row ${'abcdef'[i]}  ${numbers[i]} ${one}`).join('\n')).includes('bars')
        assert(bars === (new Set(units).size === 1), `${units}: ${bars ? 'bars' : 'no bars'}`)
      })
      assert(kindsOf('Chair  1 week\nRadio  2 weeks').includes('bars'), 'one week and two weeks are one unit')
      assert(!kindsOf('Fri 4  19:00\nSat 12  20:00').includes('bars'), 'hours of the day are no amounts')
      const word = fc.constantFrom('夜跑', '到', '海', '没', '寄出', '的', '信', '水面', '以下', '花期', '记得', '最后', '一跳')
      holds(fc.record({ words: fc.array(word, { minLength: 1, maxLength: 4 }), most: fc.integer({ min: 1, max: 3 }) }), 100, ({ words, most }) => {
        const title = words.join('')
        const lines = titleLines(title, most)
        assert(lines.join('') === title && lines.length <= most, `${title} is set as ${lines}`)
        if (title.length > 1 && title.length <= 6) assert(lines.every((line) => line.length > 1), `${title} leaves one character alone: ${lines}`)
      })
    },
  },
  {
    name: 'layout generate: every arrangement is a page that opens clean, with its type whole and inside the margins, clear of what stays, the locked elements untouched, and the same again when asked again',
    fix: 'no past bug: written with "generate" in the layout editor',
    async check() {
      await Promise.all([loadFaces(GENERATE_FACES, readToolAsset, TITLES.join('')), loadPhrases(readToolAsset)])
      let made = 0
      holds(input, 24, ({ title, subtitle, meta, body, canvas, margin, ink, picture: with_, lock, pick }) => {
        const drawn = picture(ink)
        const pictures = with_ ? { art: drawn.picture } : {}
        const start: AxisPage = {
          format: 'axis/2',
          canvas,
          grid: { margin },
          elements: [
            ...(with_ ? [{ id: 'art', tool: 'contour', frame: { columns: [2, 8], rows: [3, 9] } } as const] : []),
            { id: 'words', text: title, size: 300 },
            ...(lock === 'note' ? [{ id: 'note', text: 'Axis', size: 60, frame: { columns: [1, 3], rows: [1, 1] } } as const] : []),
          ],
          ...(lock === 'none' || (lock === 'picture' && !with_) ? {} : { overrides: { [lock === 'note' ? 'note' : 'art']: { locked: true } } }),
        }
        const own = readLayoutFrom(read(start), composePage(read(start), pictures).layers)
        assert(own.title === title && own.picture === (with_ ? 'art' : undefined), `the page was read as ${JSON.stringify(own)}`)
        const source: AxisPage = { ...start, layout: { ...own, subtitle, meta, body } }
        const run = (from: AxisPage, at: number) => generateLayout(from, read(from), composePage(read(from), pictures).layers, at, with_ ? drawn.pixels : undefined)
        const got = run(source, pick)
        if ('refused' in got) {
          assert(got.refused === (from === 'chart' ? 'room' : 'dense'), `refused: ${got.refused}`)
          return
        }
        made += 1
        assert(got.pick >= 1 && got.pick <= got.count, `pick ${got.pick} of ${got.count}`)
        const page = read(got.page)
        const { layers, notices } = composePage(page, pictures)
        assert(!notices.length, `the type does not fit its frames: ${JSON.stringify(notices)}`)
        const words = layers.filter(({ id }) => page.layout?.made?.[id])
        // Every word is on the page, spaces of a Latin title and all.
        const said = page.elements.flatMap((element) => (element.kind === 'text' ? [element.text.text] : []))
        for (const line of [...meta.split(' · '), ...body.split('\n')].filter(Boolean)) assert(said.some((text) => text.includes(line)), `${line} is lost`)
        if (/^[A-Z]/.test(title)) for (const word of title.split(/\s/)) assert(said.some((text) => text.toLowerCase().split(/\s/).includes(word.toLowerCase())), `${word} is not a word of its own`)
        const area = page.grid.area
        for (const { id, box } of words) {
          // A descender may hang under the last line.
          assert(box.x >= area.x - 6 && box.x + box.w <= area.x + area.w + 6 && box.y >= area.y - 6 && box.y + box.h <= area.y + area.h + 40, `${id} leaves the margins: ${JSON.stringify({ box, area })}`)
        }
        const set = (part: string) => words.filter(({ id }) => page.layout!.made![id] === part)
        assert(set('title').length > 0 && (!subtitle || set(subtitle === '十二盏灯' ? 'meta' : 'subtitle').length > 0) && (!meta || set('meta').length > 0) && (set('body').length === (body ? 1 : 0) || (body === LINES.join('\n') && set('body').length === LINES.length)), `words are missing: ${JSON.stringify(page.layout)}`)
        // In the blocks round a picture its lines stand as close as small text does.
        const keeps = set('body').length > 1 ? 6 : BODY_GAP - 16
        for (const copy of set('body')) for (const other of words) assert(other === copy || apart(copy.box, other.box, keeps), `the running text stands on ${other.id}`)
        for (const id of Object.keys(start.overrides ?? {})) {
          assert(JSON.stringify(got.page.elements.find((element) => element.id === id)) === JSON.stringify(start.elements.find((element) => element.id === id)), `${id} is locked and changed`)
        }
        const note = layers.find(({ id }) => id === 'note')
        if (note) for (const other of layers) assert(other === note || (other.id === 'art' && other.kind === 'graphic') || apart(note.box, other.box, 60), `${other.id} stands on the locked note`)
        const still = layers.find(({ id }) => id === 'art')
        if (lock === 'picture' && still?.kind === 'graphic') {
          const { fine } = pixelOccupancy(drawn.pixels)
          for (const { id, box } of words) {
            const at = [box.x - still.x, box.y - still.y, box.x + box.w - still.x, box.y + box.h - still.y].map((value) => value / still.scale) as [number, number, number, number]
            assert(!fine!(...at), `${id} stands on the locked picture`)
          }
        }
        // One line of a part locked, the others are still there.
        const [line, ...others] = Object.entries(got.page.layout!.made!).filter(([, part]) => part === 'body').map(([id]) => id)
        if (others.length) {
          const next = run({ ...got.page, overrides: { ...got.page.overrides, [line]: { locked: true } } }, got.pick)
          if ('page' in next) for (const id of others) assert(next.page.elements.some((element) => element.id === id), `${id} went when ${line} was locked`)
        }
        const again = run(got.page, got.pick)
        assert('page' in again && JSON.stringify(again.page) === JSON.stringify(got.page), 'asked again, the same arrangement differs')
        // How the title is printed stays with it from one arrangement to the next.
        const isTitle = (from: AxisPage, id: string) => from.layout!.made![id] === 'title'
        const inked = run({ ...got.page, elements: got.page.elements.map((element) => (isTitle(got.page, element.id) ? { ...element, finish: { kind: 'foil' as const }, overprint: true } : element)) }, (got.pick % got.count) + 1)
        assert('page' in inked && inked.page.elements.filter(({ id }) => isTitle(inked.page, id)).every((element) => element.finish?.kind === 'foil' && element.overprint), 'the title lost its finish or its overprint')
      }, { examples: [SENTENCE] })
      assert(made > 0, 'no page was arranged')
    },
  },
  {
    name: 'layout generate: a page with rows keeps every word, its type whole, inside the page and clear of the rows and of other type, every picture on it, and is the same again when asked again',
    fix: 'while it was written: the third note was left out without a word where the room was short, and a title set down the side broke in two',
    async check() {
      const chartPage = { format: 'axis/2', elements: [{ id: 'rows', tool: 'data-chart' }] } as AxisPage
      await Promise.all([loadFaces(generateFaces(chartPage), readToolAsset, '慢慢发开'), loadPhrases(readToolAsset)])
      let dense = 0
      const flat = (text: string) => text.replace(/\s/g, '').toLowerCase()
      holds(denseInput, 10, ({ title, subtitle, meta, notes, rows, canvas, margin, ink, picture: with_, pieces, from, pick }) => {
        const drawn = picture(ink)
        const small = Array.from({ length: pieces }, (_, i) => `piece-${i}`)
        const ids = [...(with_ ? ['art'] : []), ...small]
        const pictures = Object.fromEntries([...ids, 'rows'].map((id) => [id, drawn.picture]))
        const source: AxisPage = {
          format: 'axis/2',
          canvas,
          grid: { margin },
          elements: [
            ...ids.map((id) => ({ id, tool: 'contour', frame: { columns: [2, 8], rows: [3, 9] } }) as const),
            ...(from === 'chart' ? [{ id: 'rows', tool: 'data-chart', inputs: { rows: ROWS[rows] }, frame: { columns: [1, 12], rows: [8, 12] } } as const] : []),
          ],
          layout: { title, subtitle, meta, body: notes.join('\n\n'), ...(with_ ? { picture: 'art' } : {}), ...(from === 'chart' ? {} : { style: 'dense' as const }), ...(from === 'typed' ? { rows: ROWS[rows] } : {}) },
        }
        const run = (at: AxisPage) => generateLayout(at, read(at), composePage(read(at), pictures).layers, pick, with_ ? drawn.pixels : undefined)
        const got = run(source)
        if ('refused' in got) {
          assert(got.refused === (from === 'chart' ? 'room' : 'dense'), `refused: ${got.refused}`)
          return
        }
        const page = read(got.page)
        const { layers, notices } = composePage(page, pictures)
        assert(!notices.length, `the type does not fit its frames: ${JSON.stringify(notices)}`)
        for (const id of [...ids, ...(from === 'none' ? [] : ['rows'])]) assert(layers.some((layer) => layer.id === id), `${id} is gone`)
        const said = flat(page.elements.flatMap((element) => (element.kind === 'text' ? [element.text.text] : [])).join(''))
        for (const words of [...(title.match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) ?? []), subtitle, ...meta.split(' · '), ...notes.flatMap((note) => note.split('\n'))]) assert(said.includes(flat(words)), `${words} is lost`)
        for (const word of title.match(/[A-Za-z0-9]+/g) ?? []) assert(page.elements.some((element) => element.kind === 'text' && element.text.text.toLowerCase().includes(word.toLowerCase())), `${word} is broken in two`)
        // Without room for a dense poster the page is arranged as one without rows is.
        const chart = got.page.elements.find(({ id }) => id === 'rows')
        if (from !== 'none' && (!chart || !('parameters' in chart) || !chart.parameters?.['chart.kind'])) return
        dense += 1
        const type = layers.filter(({ id }) => !['shape', 'rows'].includes(page.layout?.made?.[id] ?? 'shape'))
        const { width, height } = RATIO_SIZES[canvas]
        for (const one of type) {
          assert(one.box.x >= 0 && one.box.y >= 0 && one.box.x + one.box.w <= width && one.box.y + one.box.h <= height, `${one.id} leaves the page: ${JSON.stringify(one.box)}`)
          for (const other of type) assert(one === other || apart(one.box, other.box, 0), `${one.id} stands on ${other.id}`)
          const frame = page.elements.find(({ id }) => id === 'rows')?.frame
          if (frame && 'x' in frame) assert(apart(one.box, frame, 0), `${one.id} stands on the rows`)
        }
        const again = run(got.page)
        assert('page' in again && JSON.stringify(again.page) === JSON.stringify(got.page), 'asked again, the same arrangement differs')
        // Made plain again, the chart leaves the panel or the photo it was coloured for.
        const plain = run({ ...got.page, layout: { ...got.page.layout, style: 'plain' } })
        const after = 'page' in plain ? plain.page.elements.find(({ id }) => id === 'rows') : undefined
        assert(!after || !('parameters' in after) || !['mono', 'reversed'].includes(String(after.parameters?.['chart.fill'])), 'the chart keeps the colour of a panel that is gone')
        // Its rows taken away, the page is one without rows.
        const bare = run({ ...got.page, elements: got.page.elements.map((element) => (element.id === 'rows' && 'tool' in element ? { ...element, inputs: { rows: '' } } : element)) })
        assert('page' in bare || bare.refused !== 'dense' || from === 'none', 'without its rows the page is refused')
      })
      assert(dense > 0, 'no dense page was arranged')
    },
  },
  {
    name: 'layout looks: a look is laid over every arrangement once, small type stays above the glass and clear of the tiles, it is the same again when asked again, and taken off it leaves the page as it was',
    fix: 'while it was written: the ground of the tiles was open, so the picture showed through; tiles lay over a title that stood behind the picture; small type that changes colour over the title was lost under glass; text of the user\'s own lay under it; a hidden picture came back as tiles; a track of the tiles stayed on the glass',
    async check() {
      await Promise.all([loadFaces(GENERATE_FACES, readToolAsset, `${TITLES.join('')}${BODY}`), loadPhrases(readToolAsset)])
      const seen = new Set<string>()
      holds(fc.tuple(input, fc.constantFrom('glass' as const, 'tiles' as const, 'lines' as const)), 24, ([{ title, subtitle, meta, body, canvas, margin, ink, picture: with_, lock, pick }, look]) => {
        const drawn = picture(ink)
        const source: AxisPage = {
          format: 'axis/2',
          canvas,
          grid: { margin },
          elements: [...(lock === 'note' ? [{ id: 'mine', text: '借阅处', size: 28, frame: { x: margin, y: margin, w: 300, h: 60 } }] : []), ...(with_ ? [{ id: 'art', tool: 'contour', frame: { columns: [2, 8] as [number, number], rows: [3, 9] as [number, number] } }] : [])],
          layout: { title, subtitle, meta, body, look, ...(with_ ? { picture: 'art' } : {}) },
        }
        const run = (from: AxisPage) => generateLayout(from, read(from), composePage(read(from), { art: drawn.picture, look: drawn.picture, 'look-2': drawn.picture }).layers, pick, with_ ? drawn.pixels : undefined)
        const got = run(source)
        if ('refused' in got) {
          assert(got.refused === 'room' || (got.refused === 'look' && look !== 'lines' && !(look === 'tiles' && with_)), `${look} is refused: ${got.refused}`)
          return
        }
        seen.add(look)
        const page = read(got.page)
        assert(!page.issues.length, JSON.stringify(page.issues))
        const { elements, layout } = got.page
        const at = elements.findIndex((element) => 'tool' in element && ['ribbed-glass', 'photo-tiles', 'construction'].includes(element.tool))
        const looks = Object.values(layout?.made ?? {}).filter((part) => part === 'look').length
        assert(at >= 0 && looks === (look === 'tiles' ? 2 : 1), `${looks} elements of the look`)
        elements.forEach((element, i) => {
          if ('text' in element && look === 'glass' && layout?.made?.[element.id] !== 'title') assert(i > at, `${element.id} lies under the glass`)
        })
        if (look === 'tiles') {
          const frame = elements[at].frame
          for (const layer of composePage(page, { art: drawn.picture, look: drawn.picture }).layers) {
            const part = layout?.made?.[layer.id]
            if (part && part !== 'look' && part !== 'title' && frame && 'w' in frame && !layer.rotate) assert(elements.findIndex(({ id }) => id === layer.id) > at, `${layer.id} lies under the tiles`)
          }
        }
        const again = run(got.page)
        assert('page' in again && JSON.stringify(again.page) === JSON.stringify(got.page), 'asked again, the same look differs')
        if (with_ && look === 'tiles') {
          const hidden = run({ ...got.page, overrides: { ...got.page.overrides, art: { hidden: true } } })
          assert('refused' in hidden, 'a hidden picture is laid out as tiles')
          const moving = { ...got.page, timeline: { seconds: 4, fps: 24, tracks: [{ target: 'look.parameters.tiles.columns', keys: [{ t: 0, value: 3 }, { t: 0.5, value: 5 }] }] } } as AxisPage
          for (const next of ['tiles', 'lines'] as const) {
            const moved = run({ ...moving, layout: { ...moving.layout, look: next } })
            assert('page' in moved && !read(moved.page).issues.length && (moved.page.timeline?.tracks.length ?? 0) === (next === 'tiles' ? 1 : 0), `tracks of the tiles, made ${next}`)
          }
          const bared = removeElement(got.page, 'look')
          assert(!bared.elements.some(({ id }) => id.startsWith('look')), 'the ground of the tiles stays without them')
        }
        const bare = run({ ...got.page, layout: { ...got.page.layout, look: undefined } })
        assert('page' in bare && !bare.page.elements.some(({ id }) => id.startsWith('look')) && !Object.values(bare.page.layout?.made ?? {}).includes('look'), 'the look stays after it is taken off')
      })
      assert(seen.size === 3, `only ${[...seen]} were laid`)
    },
  },
  {
    name: 'layout series: the pages of a series share one arrangement, its faces and one title size, each opens clean with its own words, picture and palette, and the same again when asked again',
    fix: 'no past bug: written with `axis generate --series`',
    async check() {
      await Promise.all([loadFaces(GENERATE_FACES, readToolAsset, SERIES_TEXTS.flat().join('')), loadPhrases(readToolAsset)])
      const seen = new Set<string>()
      const palettes = ['ref-black-white', 'ref-cream-blue', 'ref-orange-black', 'ref-grey-red']
      holds(seriesInput, 12, ({ texts, canvas, margin, ink, picture: with_ }) => {
        const drawn = ink.map(picture)
        const sources = texts.map(([title, subtitle, meta], i): AxisPage => ({
          format: 'axis/2',
          canvas,
          palette: palettes[i],
          grid: { margin },
          elements: with_ ? [{ id: 'art', tool: 'contour', frame: { columns: [2, 8], rows: [3, 9] } }] : [],
          layout: { title, subtitle, meta, ...(with_ ? { picture: 'art' } : {}) },
        }))
        const pictures = (i: number) => (with_ ? { art: drawn[i].picture } : {})
        const run = () => generateSeries(sources.map((source, i) => ({ source, page: read(source), layers: composePage(read(source), pictures(i)).layers, pixels: with_ ? drawn[i].pixels : undefined })))
        const all = run()
        for (const { kind, pages } of all) {
          seen.add(kind)
          assert(pages.length === texts.length, `${kind}: ${pages.length} pages of ${texts.length}`)
          assert(with_ === kind in AROUND, `${kind}: a series ${with_ ? 'with' : 'without'} pictures`)
          const type = pages.map((made, i) => {
            const page = read(made)
            const { layers, notices } = composePage(page, pictures(i))
            assert(!notices.length, `${kind} ${i}: ${JSON.stringify(notices)}`)
            assert(made.palette === palettes[i], `${kind} ${i} lost its palette`)
            const { area } = page.grid
            for (const { id, box } of layers) if (page.layout?.made?.[id]) assert(box.x >= area.x - 6 && box.x + box.w <= area.x + area.w + 6 && box.y >= area.y - 6 && box.y + box.h <= area.y + area.h + 40, `${kind} ${i}: ${id} leaves the margins`)
            const set = page.elements.flatMap((element) => (element.kind === 'text' ? [{ part: page.layout!.made![element.id], ...element.text }] : []))
            const said = set.map(({ text }) => text).join('')
            for (const word of [...texts[i][0], ...texts[i][2].split(' · ')]) assert(said.includes(word), `${kind} ${i}: ${word} is lost`)
            return set
          })
          for (const part of with_ ? ['title', 'subtitle'] : ['title']) {
            const own = type.flat().filter((text) => text.part === part)
            const sizes = own.map(({ size }) => size)
            assert(Math.max(...sizes) - Math.min(...sizes) < 1, `${kind}: the ${part} is set at ${sizes.join(', ')}`)
            assert(new Set(own.map(({ face }) => face)).size === 1, `${kind}: the ${part} has more than one face`)
          }
        }
        assert(JSON.stringify(run()) === JSON.stringify(all), 'the same pages gave another series')
      }, { examples: SERIES })
      const kinds = (shape: [number, number, number, number], subtitle: string) => {
        const pages = ['落地之前', '山城有光'].map((title) => {
          const drawn = picture(shape)
          const source: AxisPage = { format: 'axis/2', canvas: '4:5', palette: palettes[0], elements: [{ id: 'art', tool: 'contour', frame: { columns: [2, 8], rows: [3, 9] } }], layout: { title, subtitle, meta: '个展 · 3.08 · 南岸旧仓库', picture: 'art' } }
          return { source, page: read(source), layers: composePage(read(source), { art: drawn.picture }).layers, pixels: drawn.pixels }
        })
        return generateSeries(pages).map(({ kind }) => kind)
      }
      // Four corners do without a subtitle; a tall slim subject leads a page of small type as a broad one does.
      assert(kinds([0.5, 0.5, 0.4, 0.5], '').includes('corners'), 'two pages without a subtitle have no four corners')
      const slim = kinds([0.5, 0.5, 0, 1], 'City Lights')
      for (const kind of ['edge', 'diagonal', 'curve'] as const) assert(slim.includes(kind), `a slim subject has no ${kind}: ${slim.join(', ')}`)
      assert(seen.size >= 5, `only ${[...seen].join(', ')} came out`)
    },
  },
]
