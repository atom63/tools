import { loadFaces } from '../../src/tools/layout/face'
import { loadPhrases } from '../../src/tools/layout/phrases'
import { createOccupancy, stampRect } from '../../src/tools/occupancy'
import { overLockups, TYPE_FACES, typeLayouts } from '../../src/tools/layout/type'
import { interlockSet } from '../../src/tools/layout/type/interlock'
import { cornersPoster, CURVE_LINES, CURVE_TITLE, curvePoster, DIAGONAL_TITLE, diagonalPoster, EDGE_CELL, EDGE_PICTURE_MIN, EDGE_TITLE, edgePoster, HALF_TITLE, halfSurroundPoster, OPTICAL, opticalSize, PICTURE_MIN, type ArtInk, type PicturePoster, SURROUND_LATIN, SURROUND_LINES, SURROUND_TITLE, surroundPoster } from '../../src/tools/layout/type/picture'
import { bleedLayouts, CUT_MOST, TITLE_FRAMES, type TitleFrame } from '../../src/tools/layout/type/bleed'
import { typeText } from '../../src/tools/layout/type/text'
import { turnedParts, turnLayouts, type TurnSide, type TurnText } from '../../src/tools/layout/type/turn'
import { abs, STEP, TOL, union } from '../../src/tools/layout/type/common'
import { HALO, placeOver } from '../../src/tools/layout/type/over'
import { findTool } from '../../src/tools'
import { loadAllSampleImages } from '../../src/tools/image/store'
import { layoutQa } from '../../src/tools/layout/layer'
import type { OverType } from '../../src/tools/layout/type'
import { buildToolRequest } from '../../src/tools/request'
import type { RatioId } from '../../src/tools/ratios'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * A lockup on a picture that fills the page, over generated line fields. The oracle is written out here: the
 * lockup's ink stays inside the type area on its top or bottom margin, the picture's body is given the rest of
 * the type area a section step away, the lockup's ink box grown by the halo never holds a cell the picture keeps
 * for itself (the summit mark), and the places come on the page's axis first, then calmest first.
 */

const COPIES = [
  { title: '城市更新计划', subtitle: 'Urban Renewal', body: '', meta: '旧城改造提案展 · 12.20—01.18' },
  { title: '夜读', subtitle: 'Night Reading', body: '', meta: '每周五 · 21:00' },
  { title: '睡不着的城市', subtitle: 'Sleepless Cities', body: '', meta: '读书会 · 03.08' },
]
const input = fc.record({
  copy: fc.constantFrom(...COPIES),
  tall: fc.constantFrom(800, 1000),
  kept: fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }),
  dense: fc.array(fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }), v: fc.double({ min: 0.05, max: 0.9, noNaN: true }) }), { maxLength: 6 }),
  k: fc.constantFrom(1, 2),
})

/** A picture to set: a head over a stem a third as wide, so its box has empty room beside the stem. */
function subject(wide: number, lean: number): ArtInk {
  const [l, r, t, b, mid] = [100, 100 + 400 * wide, 100, 500, 300]
  const stem = { l: l + (r - l) * lean - (r - l) / 6, r: l + (r - l) * lean + (r - l) / 6 }
  const [head, foot] = [(r - l) * (mid - t), (stem.r - stem.l) * (b - mid)]
  const parts = [{ l, r, t, b: mid }, { ...stem, t: mid, b }]
  return {
    l, r, t, b, top: new Float32Array(0), bottom: new Float32Array(0), n: head + foot,
    mx: (head * ((l + r) / 2) + foot * ((stem.l + stem.r) / 2)) / (head + foot), my: (head * 200 + foot * 400) / (head + foot),
    inks: (box) => parts.some((part) => box.l < part.r && part.l < box.r && box.t < part.b && part.t < box.b),
  }
}

type Side = 'start' | 'middle' | 'end'

/**
 * The picture's ink, not its box, keeps a section step from every run; it looks no larger than its arrangement asks for;
 * and it stands where `at` says in `area`. It is not smaller than it has to be either: one step larger, it is over its size,
 * out of the area or too near a run wherever it may stand. `beside` are the lines that move with its top.
 */
function clear({ runs, art, margin }: PicturePoster, ink: ArtInk, page: { width: number; height: number }, most: number, title: string, at: { x: Side; y: Side }, area = { l: margin, r: page.width - margin, t: margin, b: page.height - margin }, beside: string[] = []) {
  const near = (x: number, y: number, q: number, by: number) => runs.some((run) => {
    const k = abs(run)
    const down = beside.includes(run.group ?? '') ? y - art.y : 0
    return ink.inks({ l: (k.l - by - x) / q + ink.l, r: (k.r + by - x) / q + ink.l, t: (k.t + down - by - y) / q + ink.t, b: (k.b + down + by - y) / q + ink.t })
  })
  assert(!near(art.x, art.y, art.q, STEP.section - 1), `${title}: the picture's ink is under a section step from a run`)
  const share = (opticalSize(ink) * art.q) / Math.sqrt((page.width - 2 * margin) * (page.height - 2 * margin))
  assert(share <= most + 0.001, `${title}: the picture looks ${share.toFixed(2)} of the type area large`)
  /** Where a picture of scale q may stand on an axis. */
  const places = (side: Side, from: number, to: number, own: number, mass: number) => {
    if (side !== 'middle') return [side === 'start' ? from : to - own]
    return Array.from({ length: 21 }, (_, i) => Math.min(to - own, Math.max(from, (from + to) / 2 - (own / 2 + mass) / 2 + ((i - 10) / 100) * (to - from))))
  }
  const xs = (q: number) => places(at.x, area.l, area.r, (ink.r - ink.l) * q, (ink.mx - ink.l) * q)
  const ys = (q: number) => places(at.y, area.t, area.b, (ink.b - ink.t) * q, (ink.my - ink.t) * q)
  const inside = (value: number, all: number[]) => value >= Math.min(...all) - 1 && value <= Math.max(...all) + 1
  assert(inside(art.x, xs(art.q)) && inside(art.y, ys(art.q)), `${title}: the picture stands at ${art.x.toFixed(0)}, ${art.y.toFixed(0)}, out of its place`)
  const q = art.q / 0.985
  const out = share / 0.985 > most - 0.001 || (ink.r - ink.l) * q > area.r - area.l - 0.5 || (ink.b - ink.t) * q > area.b - area.t - 0.5
  assert(out || ys(q).every((y) => xs(q).every((x) => near(x, y, q, STEP.section + 0.5))), `${title}: the picture looks ${share.toFixed(2)} of the type area large and has room to grow`)
}

export const properties: Property[] = [
  {
    name: 'type over: a lockup on a full-bleed picture hangs on the top or bottom of the type area and leaves the rest to the body of the picture, never covers a kept cell, and stands on the axis of the page before it hangs on a side, the calmer end first',
    fix: 'layout dimension 4 (type on a full-bleed picture): the first placement covered the summit of the contour map; posters whose far end stood empty failed the sample review',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      let placed = 0
      await holds(input, 40, ({ copy, tall, kept, dense, k }) => {
        const page = { width: 800, height: tall }
        const margin = 48
        const field = createOccupancy(page.width * k, page.height * k)
        for (const d of dense) stampRect(field, d.x * page.width * k, d.y * page.height * k, 200 * k, 160 * k, d.v)
        stampRect(field, kept.x * (page.width - 40) * k, kept.y * (page.height - 20) * k, 40 * k, 20 * k, 1)
        for (const layout of overLockups(copy, page, margin).slice(0, 2)) {
          const places = placeOver(layout, page, margin, () => field, k)
          places.forEach((place, i) => {
            placed += 1
            const u = union(place.runs.map(abs))
            assert(u.l >= margin - TOL && u.r <= page.width - margin + TOL && u.t >= margin - TOL && u.b <= page.height - margin + TOL, `the lockup leaves the type area: ${JSON.stringify(u)}`)
            const [c0, r0] = [Math.floor(((u.l - HALO) * k) / field.cell), Math.floor(((u.t - HALO) * k) / field.cell)]
            const [c1, r1] = [Math.ceil(((u.r + HALO) * k) / field.cell), Math.ceil(((u.b + HALO) * k) / field.cell)]
            for (let r = Math.max(0, r0); r < Math.min(field.rows, r1); r += 1) for (let c = Math.max(0, c0); c < Math.min(field.cols, c1); c += 1) assert(field.data[r * field.cols + c] < 1, `the lockup covers a kept cell at ${c},${r}`)
            const top = place.place.y === 'top'
            assert(Math.abs(top ? u.t - margin : page.height - margin - u.b) <= TOL, `the lockup hangs on neither the top nor the bottom margin: ${JSON.stringify(u)}`)
            assert(Math.abs(top ? place.body.t - u.b - STEP.section : u.t - place.body.b - STEP.section) <= TOL && Math.abs(top ? place.body.b - (page.height - margin) : place.body.t - margin) <= TOL, `the picture's band is not the rest of the type area: ${JSON.stringify(place.body)}`)
            const side = (q: typeof place) => (q.place.x === 'axis' ? 0 : 1)
            if (i) assert(side(place) > side(places[i - 1]) || (side(place) === side(places[i - 1]) && Math.round(place.covered * 400) >= Math.round(places[i - 1].covered * 400)), `place ${i} comes before place ${i - 1}`)
          })
        }
        return true
      })
      assert(placed > 0, 'no lockup was placed')
    },
  },
  {
    name: 'type over: the lockup on a full-bleed picture is the type-only poster\u2019s own, no wider than 62% of the short side, never one stretched to the type area',
    fix: 'sample review: lockups solved at the type area\u2019s width tracked their middle lines to 0.9 em, pushed the Latin line out of the middle level and stood 88% of the page wide',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      for (const copy of COPIES) {
        for (const tall of [800, 1000]) {
          const page = { width: 800, height: tall }
          const lockups = overLockups(copy, page, 48)
          assert(lockups.length > 0, `no lockup for ${copy.title} at ${tall}`)
          const own = new Set(typeLayouts('interlock', copy, page.width / page.height).map((layout) => layout.sig))
          for (const layout of lockups) {
            const u = union(layout.runs.map(abs))
            assert(u.r - u.l <= 0.62 * 800 + TOL, `${copy.title} ${layout.sig}: the lockup is ${Math.round(u.r - u.l)} px wide`)
            if (tall === 1000) assert(own.has(layout.sig), `${copy.title} ${layout.sig} is not one of the type-only poster's lockups`)
          }
        }
      }
    },
  },
  {
    name: 'type over: a wall of signs or a filled sheet of the contour map keeps to a band of the page and the lockup stands on paper, a section step from it',
    fix: 'the layer set a poster title with a ground outline over the wall of signs, which filled the page behind it (the sign wall gave no line field, so the full-bleed arrangement skipped it)',
    async check() {
      const tools = { 'sign-wall': findTool('sign-wall'), contour: findTool('contour') }
      assert(tools['sign-wall'] !== undefined && tools.contour !== undefined, 'no sign-wall or contour tool')
      await Promise.all([tools['sign-wall']!.prepare?.(readToolAsset), tools.contour!.prepare?.(readToolAsset), loadAllSampleImages(readToolAsset), loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const walls = fc.record({
        copy: fc.constantFrom(...COPIES),
        sample: fc.constantFrom('chair', 'table-lamp', 'monstera', 'sneaker'),
        kind: fc.constantFrom(['sign-wall', 'sign.layout', 'split'], ['sign-wall', 'sign.layout', 'front'], ['sign-wall', 'sign.layout', 'fill'], ['contour', 'contour.style', 'bands'], ['contour', 'contour.style', 'paper']),
        ratio: fc.constantFrom<RatioId>('4:5', '1:1', '3:4'),
        seed: fc.integer({ min: 1, max: 999 }),
      })
      for (const tool of Object.values(tools)) for (const copy of COPIES) await tool!.prepareFor?.({ 'layout.mode': 'avoid', 'layout.solver': 'picture' }, readToolAsset, { 'layout.title': copy.title, 'layout.subtitle': copy.subtitle, 'layout.body': '', 'layout.meta': copy.meta })
      await holds(walls, 16, ({ copy, sample, kind, ratio, seed }) => {
        const tool = tools[kind[0] as keyof typeof tools]
        const layout = `${kind[0]} ${kind[2]}`
        const parameters = { 'layout.mode': 'avoid', 'layout.solver': 'picture', [kind[1]]: kind[2] }
        const inputs = { subject: `sample:${sample}`, 'layout.title': copy.title, 'layout.subtitle': copy.subtitle, 'layout.body': '', 'layout.meta': copy.meta }
        let seen: { k: number; over: OverType; artSvg: string } | undefined
        layoutQa.over = (qa) => { seen = qa }
        const output = tool!.run(buildToolRequest(tool!, { seed, ratio, inputs, parameters }))
        layoutQa.over = undefined
        assert(seen !== undefined && output.stats.layoutSolver === 16, `${sample} ${layout} ${ratio}: the lockup was not set beside the wall (solver ${output.stats.layoutSolver})`)
        const { poster } = seen!.over
        const u = union(poster.runs.map(abs))
        const page = { width: Math.round(output.width / seen!.k), height: Math.round(output.height / seen!.k) }
        assert(Math.abs((u.l + u.r) / 2 - page.width / 2) <= TOL || Math.abs(u.l - poster.margin) <= TOL || Math.abs(page.width - poster.margin - u.r) <= TOL, 'the lockup hangs on no line across')
        const step = poster.place.y === 'top' ? poster.body.t - u.b : u.t - poster.body.b
        assert(Math.abs(step - STEP.section) <= TOL, `the band starts ${step.toFixed(1)} px from the lockup`)
        // The band's rows hold no type: the wall may run to the page edges there.
        for (const run of poster.runs) { const b = abs(run); assert(b.b <= poster.body.t + TOL || b.t >= poster.body.b - TOL, `${run.role} stands in the wall's band`) }
        return true
      })
    },
  },
  {
    name: 'type bleed: the title frame sets the first row on the margin line, the paper edge or one margin off the paper, cuts at most half of it, keeps every other line in the type area, the foot line on the bottom margin, and stacks only a title of two or three characters',
    fix: 'new arrangement (layout.titleFrame: bleed as the place of the title frame against one fixed margin, short titles a character to a row), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Bleed", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const bled = fc.record({ copy: fc.constantFrom(...COPIES), tall: fc.constantFrom(800, 1000), frame: fc.constantFrom<TitleFrame>('margin', 'edge', 'bleed'), margin: fc.constantFrom(40, 48, 56) })
      await holds(bled, 24, ({ copy, tall, frame, margin }) => {
        const top = TITLE_FRAMES[frame] * margin
        const page = { width: 800, height: tall }
        const chars = [...copy.title.replace(/\s/g, '')].length
        for (const layout of bleedLayouts(typeText(copy), page, margin, top, interlockSet('auto', 'none'))) {
          const lock = layout.runs.filter((run) => run.group !== 'foot')
          const boxes = lock.map(abs)
          const u = union(boxes)
          const row = union(boxes.filter((b, i) => lock[i].role === 'title' && b.t <= u.t + TOL))
          assert(Math.abs(u.t - top) <= 1, `${copy.title} ${top}: the first row starts at ${u.t.toFixed(1)}`)
          assert(-top <= CUT_MOST * (row.b - row.t) + 1, `${copy.title} ${top}: more than half of the first row is off the paper`)
          lock.forEach((run, i) => assert(run.role === 'title' || boxes[i].t >= margin - TOL, `${copy.title} ${top}: ${run.role} stands above the top margin`))
          assert(u.l >= margin - TOL && u.r <= page.width - margin + TOL && u.b <= page.height - margin + TOL, `${copy.title} ${top}: the lockup leaves the margins`)
          const single = lock.filter((run) => run.role === 'title' && [...run.text].length === 1).length
          assert(chars >= 2 && chars <= 3 ? single === chars : single === 0, `${copy.title} ${top}: ${single} title rows of one character`)
          const foot = layout.runs.find((run) => run.group === 'foot')
          if (foot) { const b = abs(foot); assert(Math.abs(page.height - margin - b.b) <= 1 && Math.abs(b.l - u.l) <= 1 && b.t - u.b >= STEP.section - 1, `${copy.title} ${top}: the foot line is off its place`) }
        }
        return true
      })
    },
  },
  {
    name: 'type turn: a turned line holds no Han, hangs a quarter turn in a top corner on the side and top margins, a section step clear of the lockup, a flat line balances it in the bottom corner diagonally across, and the lockup is the type-only poster\u2019s own, unmoved',
    fix: 'new arrangement (layout.turn, dimension 5 rotation), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Rotation", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const turnedCase = fc.record({ copy: fc.constantFrom(...COPIES), ratio: fc.constantFrom(0.8, 1), side: fc.constantFrom<TurnSide>('right', 'left'), reads: fc.constantFrom<TurnText>('name', 'date'), margin: fc.constantFrom(40, 48, 56) })
      await holds(turnedCase, 24, ({ copy, ratio, side, reads, margin }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const { turned, kept, foot } = turnedParts(typeText(copy), reads)
        const own = typeLayouts('interlock', { ...copy, meta: kept.join(' · ') }, ratio)
        for (const layout of turnLayouts(own, turned, page, margin, side, interlockSet('auto', 'none').date, foot, interlockSet('auto', 'none').info)) {
          const line = layout.runs.filter((run) => run.group === 'turn')
          assert(line.length === 1 && line[0].vertical === true && !/[\u3400-\u9FFF]/u.test(line[0].text), `${copy.title}: the turned line is ${JSON.stringify(line.map((run) => run.text))}`)
          const b = abs(line[0])
          assert(Math.abs((side === 'right' ? page.width - b.r : b.l) - margin) <= 1 && Math.abs(b.t - margin) <= 1 && b.b <= page.height - margin + 1, `${copy.title} ${side}: the turned line is off the margins`)
          assert(b.b - b.t > 2 * (b.r - b.l), `${copy.title}: the line is not turned`)
          const lock = layout.runs.filter((run) => run.group !== 'turn' && run.group !== 'foot')
          const u = union(lock.map(abs))
          const gap = side === 'right' ? b.l - u.r : u.l - b.r
          assert(!(b.t < u.b && b.b > u.t) || gap >= STEP.section - 1, `${copy.title} ${side}: the turned line is ${gap.toFixed(0)} px from the lockup`)
          assert(own.some((o) => JSON.stringify(o.runs) === JSON.stringify(lock)), `${copy.title}: the lockup was changed`)
          // The foot (压脚): small text in a top corner is balanced in the bottom corner diagonally across; with the name turned, the date stands there flat, on both margins, a section step clear.
          const flat = layout.runs.filter((run) => run.group === 'foot')
          assert(flat.length === (foot.length ? 1 : 0) && (reads !== 'name' || !copy.subtitle || !typeText(copy).date || flat.length === 1), `${copy.title} ${reads}: the foot line is ${JSON.stringify(flat.map((run) => run.text))}`)
          if (flat.length) {
            const f = abs(flat[0])
            assert(Math.abs((side === 'right' ? f.l : page.width - f.r) - margin) <= 1 && Math.abs(page.height - margin - f.b) <= 1, `${copy.title} ${side}: the foot line is off the margins`)
            assert(f.t - u.b >= STEP.section - 1 && (f.t - b.b >= STEP.section - 1 || (side === 'right' ? b.l - f.r : f.l - b.r) >= STEP.section - 1), `${copy.title} ${side}: the foot line is ${(f.t - u.b).toFixed(0)} px under the lockup`)
          }
        }
        return true
      })
    },
  },
  {
    name: 'type surround: the title on the top and left margins, the foot on the bottom and right, a vertical line on the left and the turned Latin on the right no longer than the picture, short lines in the two free corners, the picture a section step from all of them, and no run tracked',
    fix: 'new arrangement (layout.surround), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Surround", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const surroundCase = fc.record({
        title: fc.constantFrom('山城有光', '坐下', '热带植物志', '早晨', '红', '上楼请走左边'),
        body: fc.constantFrom('', '七盏灯 · 一间暗房', '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安', '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安 · 多出来的一行'),
        meta: fc.constantFrom('个展 · 03.08—04.12 · 南岸旧仓库', '家具展 · 12.20 · 南岸美术馆 · 二层', '个展 · 03.08'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
        lean: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
      })
      await holds(surroundCase, 32, ({ title, body, meta, ratio, margin, wide, lean }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, lean)
        const poster = surroundPoster(typeText({ title, subtitle: 'Night Reading', body, meta }), ink, page, margin, interlockSet('auto', 'none'))
        if (meta.split('·').length < 3) { assert(!poster, `${meta}: one part of small text got four sides`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const near = (got: number, want: number, what: string) => assert(Math.abs(got - want) <= 1, `${title}: ${what} is ${(got - want).toFixed(1)} px off its line`)
        const of = (group: string) => poster.runs.filter((run) => run.group === group).map(abs)
        const [t, foot, side, turned] = [of('title')[0], of('foot')[0], of('side')[0], of('turn')[0]]
        assert(poster.runs.every((run) => !run.tracking), `${title}: a run carries tracking`)
        near(t.t, margin, 'the title\'s top'); near(t.l, margin, 'the title\'s left')
        assert(t.r - t.l <= SURROUND_TITLE.wide * (W - 2 * margin) + 1 && t.b - t.t <= SURROUND_TITLE.tall * H + 1, `${title}: the title is ${(t.r - t.l).toFixed(0)} x ${(t.b - t.t).toFixed(0)} px`)
        near(foot.b, H - margin, 'the foot\'s bottom'); near(foot.r, W - margin, 'the foot\'s right')
        near(side.l, margin, 'the vertical line\'s left'); near(turned.r, W - margin, 'the turned line\'s right')
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        const A = { l: poster.art.x, r: poster.art.x + aw, t: poster.art.y, b: poster.art.y + ah }
        near(side.t, A.t, 'the vertical line\'s top'); near(turned.t, A.t, 'the turned line\'s top')
        assert(side.b <= A.b + 2 && turned.b <= A.b + 2, `${title}: a side line is longer than the picture`)
        assert(turned.r - turned.l <= (t.b - t.t) / SURROUND_LATIN + 1, `${title}: the turned line is ${(turned.r - turned.l).toFixed(0)} px thick`)
        const [notes, credits] = [of('notes'), of('credits')]
        assert(notes.length <= SURROUND_LINES && credits.length <= SURROUND_LINES, `${title}: a block holds ${Math.max(notes.length, credits.length)} lines`)
        for (const [set, head] of [[notes, true], [credits, false]] as const) {
          if (!set.length) continue
          near(head ? Math.min(...set.map((k) => k.t)) : Math.max(...set.map((k) => k.b)), head ? margin : H - margin, 'a block')
          for (const k of set) near(head ? k.r : k.l, head ? W - margin : margin, 'a block line\'s edge')
          const rows = [...set].sort((p, q) => p.t - q.t)
          for (let i = 1; i < rows.length; i += 1) near(rows[i].t - rows[i - 1].b, STEP.tight, 'the gap between block lines')
        }
        const band = { l: margin, r: W - margin, t: Math.max(t.b, ...notes.map((k) => k.b)) + STEP.section, b: Math.min(foot.t, ...credits.map((k) => k.t)) - STEP.section }
        clear(poster, ink, page, OPTICAL.on, title, { x: 'middle', y: 'middle' }, band, ['side', 'turn'])
        assert(ah >= PICTURE_MIN * H - 1, `${title}: the picture is ${((ah / H) * 100).toFixed(0)}% high`)
        return true
      })
    },
  },
  {
    name: 'type half surround: the picture on the top and right margins, the title on the bottom and left margins with the Latin name above it, the notes on the top and left margins, the foot on the bottom and right margins with the credits a group step above, the picture a section step from every run, nothing tracked',
    fix: 'new arrangement (layout.surround = half), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Half surround", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const halfCase = fc.record({
        title: fc.constantFrom('山城有光', '坐下', '热带植物志', '早晨', '红', '上楼请走左边'),
        body: fc.constantFrom('', '七盏灯 · 一间暗房', '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安', '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安'),
        meta: fc.constantFrom('个展 · 03.08—04.12 · 南岸旧仓库', '家具展 · 12.20 · 南岸美术馆 · 二层', '个展 · 03.08'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
      })
      await holds(halfCase, 32, ({ title, body, meta, ratio, margin, wide }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, 0.5)
        const poster = halfSurroundPoster(typeText({ title, subtitle: 'Night Reading', body, meta }), ink, page, margin, interlockSet('auto', 'none'))
        if (meta.split('·').length < 3 && !body) { assert(!poster, `${meta}: nothing for the top left, yet a half surround`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const near = (got: number, want: number, what: string) => assert(Math.abs(got - want) <= 1, `${title}: ${what} is ${(got - want).toFixed(1)} px off its line`)
        const of = (group: string) => poster.runs.filter((run) => run.group === group).map(abs)
        const [t, latin, foot, notes, credits] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes'), of('credits')]
        assert(poster.runs.every((run) => !run.tracking), `${title}: a run carries tracking`)
        near(t.b, H - margin, 'the title\'s bottom'); near(t.l, margin, 'the title\'s left')
        assert(t.r - t.l <= HALF_TITLE.wide * (W - 2 * margin) + 1 && t.b - t.t <= HALF_TITLE.tall * H + 1, `${title}: the title is ${(t.r - t.l).toFixed(0)} x ${(t.b - t.t).toFixed(0)} px`)
        near(latin.l, margin, 'the Latin name\'s left')
        assert(latin.r - latin.l <= t.r - t.l + 1 || latin.b - latin.t <= 24, `${title}: the Latin name is wider than the title`)
        assert(latin.b <= t.t + 1, `${title}: the Latin name reaches into the title`)
        near(foot.b, H - margin, 'the foot\'s bottom'); near(foot.r, W - margin, 'the foot\'s right')
        assert(notes.length > 0, `${title}: the top left is empty`)
        near(Math.min(...notes.map((k) => k.t)), margin, 'the notes\' top')
        for (const k of notes) near(k.l, margin, 'a note\'s left')
        for (const k of credits) near(k.r, W - margin, 'a credit\'s right')
        for (const set of [notes, credits]) {
          const rows = [...set].sort((p, q) => p.t - q.t)
          for (let i = 1; i < rows.length; i += 1) near(rows[i].t - rows[i - 1].b, STEP.tight, 'the gap between short lines')
        }
        if (credits.length) near(foot.t - Math.max(...credits.map((k) => k.b)), STEP.group, 'the credits above the foot')
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        const A = { l: poster.art.x, r: poster.art.x + aw, t: poster.art.y, b: poster.art.y + ah }
        near(A.t, margin, 'the picture\'s top'); near(A.r, W - margin, 'the picture\'s right')
        clear(poster, ink, page, OPTICAL.half, title, { x: 'end', y: 'start' })
        assert(ah >= PICTURE_MIN * H - 1, `${title}: the picture is ${((ah / H) * 100).toFixed(0)}% high`)
        return true
      })
    },
  },
  {
    name: 'type edge: the picture on the bottom and right margins as the main visual, the title on the top and left margins with the Latin name an item step under it, the foot line on the top and right margins, the notes on the bottom and left margins, no type in the middle cell, nothing tracked',
    fix: 'new arrangement (layout.surround = edge: the page must have a main visual), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "On the edge", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const edgeCase = fc.record({
        title: fc.constantFrom('山城有光', '坐下', '热带植物志', '早晨', '红', '上楼请走左边'),
        body: fc.constantFrom('', '七盏灯 · 一间暗房', '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安', '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安 · 多出来的一句'),
        meta: fc.constantFrom('个展 · 03.08—04.12 · 南岸旧仓库', '家具展 · 12.20 · 南岸美术馆 · 二层', '个展 · 03.08'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
      })
      await holds(edgeCase, 32, ({ title, body, meta, ratio, margin, wide }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, 0.5)
        const poster = edgePoster(typeText({ title, subtitle: 'Night Reading', body, meta }), ink, page, margin, interlockSet('auto', 'none'))
        if (meta.split('·').length < 3 && !body) { assert(!poster, `${meta}: nothing for the bottom left, yet a page on the edge`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const near = (got: number, want: number, what: string) => assert(Math.abs(got - want) <= 1, `${title}: ${what} is ${(got - want).toFixed(1)} px off its line`)
        const of = (group: string) => poster.runs.filter((run) => run.group === group).map(abs)
        const [t, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
        assert(poster.runs.every((run) => !run.tracking), `${title}: a run carries tracking`)
        near(t.t, margin, 'the title\'s top'); near(t.l, margin, 'the title\'s left')
        assert(t.r - t.l <= EDGE_TITLE.wide * (W - 2 * margin) + 1 && t.b - t.t <= EDGE_TITLE.tall * H + 1, `${title}: the title is ${(t.r - t.l).toFixed(0)} x ${(t.b - t.t).toFixed(0)} px`)
        near(latin.l, margin, 'the Latin name\'s left'); near(latin.t - t.b, STEP.item, 'the Latin name under the title')
        near(foot.t, margin, 'the foot line\'s top'); near(foot.r, W - margin, 'the foot line\'s right')
        assert(foot.l - Math.max(t.r, latin.r) >= STEP.section - 1, `${title}: the foot line touches the title`)
        assert(notes.length > 0 && notes.length <= 6, `${title}: ${notes.length} notes`)
        near(Math.max(...notes.map((k) => k.b)), H - margin, 'the notes\' bottom')
        for (const k of notes) near(k.l, margin, 'a note\'s left')
        const rows = [...notes].sort((p, q) => p.t - q.t)
        for (let i = 1; i < rows.length; i += 1) near(rows[i].t - rows[i - 1].b, STEP.tight, 'the gap between notes')
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        const A = { l: poster.art.x, r: poster.art.x + aw, t: poster.art.y, b: poster.art.y + ah }
        near(A.b, H - margin, 'the picture\'s bottom'); near(A.r, W - margin, 'the picture\'s right')
        const cell = { w: EDGE_CELL * (W - 2 * margin), h: EDGE_CELL * (H - 2 * margin) }
        assert(ah >= EDGE_PICTURE_MIN * H - 1, `${title}: the picture is ${((ah / H) * 100).toFixed(0)}% high, not the main visual`)
        const mid = { l: margin + cell.w, r: W - margin - cell.w, t: margin + cell.h, b: H - margin - cell.h }
        for (const k of poster.runs.map(abs)) assert(!(k.l < mid.r - 1 && k.r > mid.l + 1 && k.t < mid.b - 1 && k.b > mid.t + 1), `${title}: type in the middle cell`)
        clear(poster, ink, page, OPTICAL.edge, title, { x: 'end', y: 'end' })
        return true
      })
    },
  },
  {
    name: 'type diagonal: the picture on the top and left margins as the main visual, the title on the bottom and right margins with the Latin name above it, the foot line on the top and right margins, the notes on the bottom and left margins, the picture a section step from every run, nothing tracked',
    fix: 'new arrangement (layout.surround = diagonal), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Diagonal", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const diagonalCase = fc.record({
        title: fc.constantFrom('山城有光', '坐下', '热带植物志', '早晨', '红', '上楼请走左边'),
        body: fc.constantFrom('', '七盏灯 · 一间暗房', '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安', '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安 · 多出来的一句'),
        meta: fc.constantFrom('个展 · 03.08—04.12 · 南岸旧仓库', '家具展 · 12.20 · 南岸美术馆 · 二层', '个展 · 03.08'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
      })
      await holds(diagonalCase, 32, ({ title, body, meta, ratio, margin, wide }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, 0.5)
        const poster = diagonalPoster(typeText({ title, subtitle: 'Night Reading', body, meta }), ink, page, margin, interlockSet('auto', 'none'))
        if (meta.split('·').length < 3 && !body) { assert(!poster, `${meta}: nothing for the bottom left, yet a diagonal`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const near = (got: number, want: number, what: string) => assert(Math.abs(got - want) <= 1, `${title}: ${what} is ${(got - want).toFixed(1)} px off its line`)
        const of = (group: string) => poster.runs.filter((run) => run.group === group).map(abs)
        const [t, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
        assert(poster.runs.every((run) => !run.tracking), `${title}: a run carries tracking`)
        near(t.b, H - margin, 'the title\'s bottom'); near(t.r, W - margin, 'the title\'s right')
        assert(t.r - t.l <= DIAGONAL_TITLE.wide * (W - 2 * margin) + 1 && t.b - t.t <= DIAGONAL_TITLE.tall * H + 1, `${title}: the title is ${(t.r - t.l).toFixed(0)} x ${(t.b - t.t).toFixed(0)} px`)
        near(latin.r, W - margin, 'the Latin name\'s right')
        assert(latin.b <= t.t + 1, `${title}: the Latin name reaches into the title`)
        near(foot.t, margin, 'the foot line\'s top'); near(foot.r, W - margin, 'the foot line\'s right')
        assert(notes.length > 0 && notes.length <= 6, `${title}: ${notes.length} notes`)
        near(Math.max(...notes.map((k) => k.b)), H - margin, 'the notes\' bottom')
        for (const k of notes) near(k.l, margin, 'a note\'s left')
        const rows = [...notes].sort((p, q) => p.t - q.t)
        for (let i = 1; i < rows.length; i += 1) near(rows[i].t - rows[i - 1].b, STEP.tight, 'the gap between notes')
        assert(Math.min(t.l, latin.l) - Math.max(...notes.map((k) => k.r)) >= STEP.section - 1, `${title}: the notes touch the title`)
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        const A = { l: poster.art.x, r: poster.art.x + aw, t: poster.art.y, b: poster.art.y + ah }
        near(A.t, margin, 'the picture\'s top'); near(A.l, margin, 'the picture\'s left')
        assert(ah >= PICTURE_MIN * H - 1, `${title}: the picture is ${((ah / H) * 100).toFixed(0)}% high`)
        clear(poster, ink, page, OPTICAL.diagonal, title, { x: 'start', y: 'start' })
        return true
      })
    },
  },
  {
    name: 'type curve: four blocks left and right in turn: the title on the top and left margins with the Latin name an item step under it, the picture on the right margin, the notes on the left margin a section step over the foot line, the foot line on the bottom and right margins, nothing tracked',
    fix: 'new arrangement (layout.surround = curve), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Curve", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const curveCase = fc.record({
        title: fc.constantFrom('山城有光', '坐下', '热带植物志', '早晨', '红', '上楼请走左边'),
        body: fc.constantFrom('', '七盏灯 · 一间暗房', '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安', '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安 · 多出来的一句'),
        meta: fc.constantFrom('个展 · 03.08—04.12 · 南岸旧仓库', '家具展 · 12.20 · 南岸美术馆 · 二层', '个展 · 03.08'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
      })
      await holds(curveCase, 32, ({ title, body, meta, ratio, margin, wide }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, 0.5)
        const poster = curvePoster(typeText({ title, subtitle: 'Night Reading', body, meta }), ink, page, margin, interlockSet('auto', 'none'))
        if (meta.split('·').length < 3 && !body) { assert(!poster, `${meta}: nothing for the third block, yet a curve`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const near = (got: number, want: number, what: string) => assert(Math.abs(got - want) <= 1, `${title}: ${what} is ${(got - want).toFixed(1)} px off its line`)
        const of = (group: string) => poster.runs.filter((run) => run.group === group).map(abs)
        const [t, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
        assert(poster.runs.every((run) => !run.tracking), `${title}: a run carries tracking`)
        near(t.t, margin, 'the title\'s top'); near(t.l, margin, 'the title\'s left')
        assert(t.r - t.l <= CURVE_TITLE.wide * (W - 2 * margin) + 1 && t.b - t.t <= CURVE_TITLE.tall * H + 1, `${title}: the title is ${(t.r - t.l).toFixed(0)} x ${(t.b - t.t).toFixed(0)} px`)
        near(latin.l, margin, 'the Latin name\'s left'); near(latin.t - t.b, STEP.item, 'the Latin name under the title')
        near(foot.b, H - margin, 'the foot line\'s bottom'); near(foot.r, W - margin, 'the foot line\'s right')
        assert(notes.length > 0 && notes.length <= CURVE_LINES, `${title}: ${notes.length} notes`)
        for (const k of notes) near(k.l, margin, 'a note\'s left')
        const rows = [...notes].sort((p, q) => p.t - q.t)
        for (let i = 1; i < rows.length; i += 1) near(rows[i].t - rows[i - 1].b, STEP.tight, 'the gap between notes')
        near(foot.t - rows[rows.length - 1].b, STEP.section, 'the notes over the foot line')
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        const A = { l: poster.art.x, r: poster.art.x + aw, t: poster.art.y, b: poster.art.y + ah }
        near(A.r, W - margin, 'the picture\'s right')
        clear(poster, ink, page, OPTICAL.curve, title, { x: 'end', y: 'middle' })
        assert(ah >= PICTURE_MIN * H - 1, `${title}: the picture is ${((ah / H) * 100).toFixed(0)}% high`)
        return true
      })
    },
  },
  {
    name: 'type corners: a title of four characters stands one to a corner with its outer ink edges on the margin lines, the picture in the middle a section step from their ink, the small lines on the head and foot margins',
    fix: 'new arrangement (layout.corners), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Four corners", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces(TYPE_FACES.interlock, readToolAsset), loadPhrases(readToolAsset)])
      const cornerCase = fc.record({
        title: fc.constantFrom('山城有光', '城市更新', '热带植物', '早晨咖啡', '植物志', '城市更新计划'),
        ratio: fc.constantFrom(0.8, 1),
        margin: fc.constantFrom(40, 48, 56),
        wide: fc.double({ min: 0.3, max: 1.6, noNaN: true }),
        lean: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
      })
      await holds(cornerCase, 24, ({ title, ratio, margin, wide, lean }) => {
        const page = { width: 800, height: Math.round(800 / ratio) }
        const ink = subject(wide, lean)
        const poster = cornersPoster(typeText({ title, subtitle: 'Night Reading', body: '', meta: '个展 · 03.08—04.12' }), ink, page, margin, interlockSet('auto', 'none'))
        if ([...title].length !== 4) { assert(!poster, `${title}: a title of ${[...title].length} characters got four corners`); return true }
        if (!poster) return true
        const [W, H] = [page.width, page.height]
        const t = poster.runs.filter((run) => run.role === 'title')
        assert(t.map((run) => run.text).join('') === title && new Set(t.map((run) => run.size)).size === 1, `${title}: the corners read ${t.map((run) => run.text).join('')}`)
        const b = t.map(abs)
        const want = [[margin, margin], [W - margin, margin], [margin, H - margin], [W - margin, H - margin]]
        for (const [i, k] of b.entries()) assert(Math.abs((i % 2 ? k.r : k.l) - want[i][0]) <= 1 && Math.abs((i < 2 ? k.t : k.b) - want[i][1]) <= 1, `${title}: character ${i + 1} is off its corner`)
        const [aw, ah] = [(ink.r - ink.l) * poster.art.q, (ink.b - ink.t) * poster.art.q]
        clear(poster, ink, page, OPTICAL.corners, title, { x: 'middle', y: 'middle' })
        assert(poster.art.x >= margin - 1 && poster.art.x + aw <= W - margin + 1 && ah >= PICTURE_MIN * H - 1, `${title}: the picture leaves the type area or is ${(ah / H * 100).toFixed(0)}% high`)
        const off = (poster.art.x + aw / 2 + poster.art.x + (ink.mx - ink.l) * poster.art.q) / 2 - W / 2
        assert(Math.abs(off) <= 0.1 * (W - 2 * margin) + 1 || poster.art.x <= margin + 1 || poster.art.x + aw >= W - margin - 1, `${title}: the picture's optical centre is ${off.toFixed(1)} px off the axis`)
        for (const run of poster.runs.filter((r) => r.role !== 'title')) {
          const k = abs(run)
          const head = run.group === 'head'
          assert(!run.tracking && Math.abs((head ? k.t : k.b) - (head ? margin : H - margin)) <= 1 && Math.abs((k.l + k.r) / 2 - W / 2) <= 1, `${title}: the ${run.group} line is off its margin or the axis`)
          assert(k.l - b[head ? 0 : 2].r >= STEP.section - 1 && b[head ? 1 : 3].l - k.r >= STEP.section - 1, `${title}: the ${run.group} line is too near the characters`)
        }
        return true
      })
    },
  },
]
