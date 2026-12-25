import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from '../cli/main'
import { resolveConfig } from '../src/config/resolve'
import { applyFormulas, FORMULAS, readFormulas } from '../src/formulas/formulas'
import { resolvePage } from '../src/page/resolve'
import type { AxisPage } from '../src/page/types'
import { toConfig } from '../src/config/write'
import { findTool, tools } from '../src/tools'
import type { RangeParameterDefinition } from '../src/engine/parameterSchema'
import { loadAllSampleImages } from '../src/tools/image/store'
import { buildToolRequest, defaultToolInputs } from '../src/tools/request'
import { readToolAsset } from './toolAssets'
import jpeg from 'jpeg-js'
import { openSession } from '../cli/browser'
import { loadConfig } from '../cli/load'
import { getToolImageInfo } from '../src/tools/image/store'
import { execFileSync } from 'node:child_process'
import { renderSvg } from '../cli/load'
import { applyCamera } from '../src/tools/camera'
import { evaluateTimeline, frameCount, frameTime, SEED_TRACK, videoSize } from '../src/tools/timeline'
import { chromium } from 'playwright'
import { separationOptions } from '../cli/separate'
import { RATIO_SIZES, toolRatios, type RatioId } from '../src/tools/ratios'

/*
 * The axis CLI, end to end: each check runs commands through `run` in a temp folder.
 * Run with `npm run verify:cli`; throws on the first failure.
 */

const dir = await mkdtemp(join(tmpdir(), 'axis-cli-'))
const elsewhere = await mkdtemp(join(tmpdir(), 'axis-cwd-'))

async function axis(argv: string[], cwd = dir) {
  let stdout = ''
  let stderr = ''
  const code = await run(argv, { cwd, stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) })
  return { code, stdout, stderr }
}

async function check(name: string, body: () => Promise<void>) {
  await body()
  console.log(`ok ${name}`)
}

/** Runs `body` with a procedure offering `ratios` (commands run in-process, so they see it). */
async function withRatios(id: string, ratios: RatioId[], body: () => Promise<void>) {
  const tool = findTool(id)!
  const before = tool.ratios
  tool.ratios = ratios
  try {
    await body()
  } finally {
    tool.ratios = before
  }
}

await check('every formula can be called by each of its names, its files exist, and its keys resolve', async () => {
  const root = new URL('../', import.meta.url)
  const page = { format: 'axis/2', elements: [{ id: 'title', text: '夜班', size: 400, frame: { columns: [1, 12], rows: [1, 5] } }, { id: 'row', text: '22:00', size: 60, frame: { columns: [1, 12], rows: [8, 9] } }] } as AxisPage
  assert.equal(new Set(FORMULAS.map((formula) => formula.id)).size, FORMULAS.length)
  for (const formula of FORMULAS) {
    assert.ok(formula.id.startsWith(`${formula.kind}-`), formula.id)
    for (const name of [formula.name, formula.en, formula.id, ...(formula.aliases ?? []), ...Object.keys(formula.variants ?? {})]) {
      const read = readFormulas(`${name}，题目 贴纸，2 张`)
      assert.deepEqual([read.formulas.map((item) => item.id), read.subject, read.count, read.unknown], [[formula.id], '贴纸', 2, []], name)
    }
    for (const file of [formula.example, formula.doc]) if (file) await readFile(new URL(file, root))
    for (const id of formula.never ?? []) assert.ok(FORMULAS.some((item) => item.id === id), `${formula.id} never ${id}`)
    const { page: applied } = applyFormulas(page, [formula])
    assert.deepEqual(resolvePage(applied, tools).issues, [], formula.id)
  }
})

await check('a request is read part by part, and its subject is never read as a name', async () => {
  const ids = (request: string) => readFormulas(request).formulas.map((formula) => formula.id)
  assert.deepEqual(ids('满色大字 + 错版 + 电工胶带，题目 夜班，1 张'), ['look-solid-colour', 'fx-misprint', 'deco-electric'])
  assert.deepEqual(ids('拆开看一碗面 + 蓝图档案，题目 夜宵 3 张'), ['idea-take-apart', 'look-blueprint'])
  assert.deepEqual(ids('从闭眼到睁眼，分 8 步 + 深夜荧光，题目「再睡，五分钟」'), ['idea-step-by-step', 'look-night'])
  assert.deepEqual(ids('百叶窗当时间表 + 胶袋，主题：错版'), ['idea-a-as-b', 'deco-sleeve'])
  const { formulas, ...rest } = readFormulas('dense layout + dense fx + 紫一点，题目「3 张床」，9 张')
  assert.deepEqual([formulas, rest], [[], { subject: '3 张床', count: 9, dense: ['layout', 'fx'], plain: false, sparse: false, unknown: ['紫一点'], notes: [] }])
  assert.deepEqual(readFormulas('主角挡住字，底下一张表 + 烫红').unknown, [])
  assert.equal(readFormulas('封膜 + 磨花').notes.length, 1)
  assert.equal(readFormulas('烫银').formulas[0].title?.tint, 'silver')
})

await check('apply replaces the surface of a page and keeps what is on it', async () => {
  const text = { id: 'title', text: '夜班', size: 400, finish: { kind: 'foil' }, frame: { columns: [1, 12], rows: [1, 5] } }
  await writeFile(join(dir, 'dress.axis.json'), JSON.stringify({ format: 'axis/2', paper: { kind: 'map' }, wear: { dirt: 1 }, elements: [text] }))
  const { code, stderr } = await axis(['apply', 'dress.axis.json', '错版 + 封膜 + 电工胶带', '-o', 'dressed.axis.json'])
  assert.equal(code, 0, stderr)
  assert.match(stderr, /电工胶带: not applied/)
  const dressed = JSON.parse(await readFile(join(dir, 'dressed.axis.json'), 'utf8'))
  assert.deepEqual([dressed.paper.kind, dressed.film.kind, dressed.wear, dressed.elements[0].finish, dressed.elements[0].text], ['screen', 'crumpled', undefined, undefined, '夜班'])
  assert.equal((await axis(['apply', 'dress.axis.json', '错版', '-o', 'dressed.axis.json'])).code, 1, 'an existing file is not written over')
  assert.equal((await axis(['apply', 'dress.axis.json', '电工胶带'])).code, 1, 'nothing to apply')
  assert.equal((await axis(['formulas', 'hello'])).code, 1)
})

const contour = findTool('contour')!
const range = contour.parameters.find((parameter): parameter is RangeParameterDefinition => parameter.kind === 'range')!
const preset = contour.presets[0]
const value = range.defaultValue === range.min ? range.max : range.min

try {
  await check('tools', async () => {
    const { code, stdout } = await axis(['tools'])
    assert.equal(code, 0)
    const lines = stdout.trim().split('\n')
    assert.equal(lines.length, tools.length)
    assert.equal(lines[0].split('\t')[0], 'glyph-fill')
  })

  await check('describe', async () => {
    const { code, stdout } = await axis(['describe', 'contour'])
    assert.equal(code, 0)
    const described = JSON.parse(stdout)
    assert.equal(described.parameters.length, contour.parameters.length)
    const first = described.parameters.find((parameter: { id: string }) => parameter.id === range.id)
    assert.deepEqual([first.min, first.max, first.step], [range.min, range.max, range.step])
    assert.deepEqual(described.canvas, { width: 1600, height: 2000 })
  })

  await check('describe unknown', async () => {
    const { code, stderr } = await axis(['describe', 'nope'])
    assert.equal(code, 1)
    assert.match(stderr, /nope/)
  })

  await check('new', async () => {
    const { code } = await axis(['new', 'contour', '--preset', preset.id, '--set', `${range.id}=${value}`, '-o', 'a.axis.json'])
    assert.equal(code, 0)
    const written = JSON.parse(await readFile(join(dir, 'a.axis.json'), 'utf8'))
    const resolved = resolveConfig({ format: 'axis/1', tool: 'contour', preset: preset.id, parameters: { [range.id]: value } }, tools)
    assert.ok('tool' in resolved)
    assert.deepEqual(written, toConfig(contour, resolved, { preset: preset.id }))
    const before = await readFile(join(dir, 'a.axis.json'), 'utf8')
    const again = await axis(['new', 'contour', '-o', 'a.axis.json'])
    assert.equal(again.code, 1)
    assert.equal(await readFile(join(dir, 'a.axis.json'), 'utf8'), before)
  })

  await check('new rejects a bad value', async () => {
    const { code, stderr } = await axis(['new', 'contour', '--set', `${range.id}=nope`, '-o', 'bad.axis.json'])
    assert.equal(code, 1)
    assert.match(stderr, new RegExp(range.id.replace('.', '\\.')))
  })

  await check('check', async () => {
    const ok = await axis(['check', 'a.axis.json'])
    assert.deepEqual([ok.code, ok.stdout, ok.stderr], [0, '', ''])
    await writeFile(join(dir, 'bad.axis.json'), JSON.stringify({ format: 'axis/9', tool: 'contour' }))
    const bad = await axis(['check', 'bad.axis.json'])
    assert.equal(bad.code, 1)
    assert.match(bad.stdout + bad.stderr, /error format/)
  })

  await check('check from elsewhere', async () => {
    const { code } = await axis(['check', join(dir, 'a.axis.json')], elsewhere)
    assert.equal(code, 0)
    const relative = await axis(['check', join('..', dir.split('/').pop()!, 'a.axis.json')], elsewhere)
    assert.equal(relative.code, 0)
  })

  await check('render svg', async () => {
    const { code, stdout } = await axis(['render', 'a.axis.json', '--svg'])
    assert.equal(code, 0, stdout)
    const svg = await readFile(join(dir, 'out', 'a.svg'), 'utf8')
    await contour.prepare?.(readToolAsset)
    await contour.prepareFor?.({ ...preset.parameters, [range.id]: value }, readToolAsset)
    const direct = contour.run(buildToolRequest(contour, { seed: 1, inputs: { ...defaultToolInputs(contour), ...preset.inputs }, parameters: { ...preset.parameters, [range.id]: value } })).svg
    assert.equal(svg, direct)
    assert.match(stdout, /out\/a\.svg/)
  })

  await check('render --out', async () => {
    const { code } = await axis(['render', 'a.axis.json', '--svg', '--out', join(elsewhere, 'renders')])
    assert.equal(code, 0)
    await readFile(join(elsewhere, 'renders', 'a.svg'), 'utf8')
  })

  await check('render from elsewhere', async () => {
    await rm(join(dir, 'out'), { recursive: true, force: true })
    const { code } = await axis(['render', join(dir, 'a.axis.json'), '--svg'], elsewhere)
    assert.equal(code, 0)
    await readFile(join(dir, 'out', 'a.svg'), 'utf8')
  })

  await check('parity: every preset of every tool', async () => {
    await loadAllSampleImages(readToolAsset)
    let count = 0
    for (const tool of tools) {
      await tool.prepare?.(readToolAsset)
      for (const item of tool.presets) {
        const file = `${tool.id}--${item.id}.axis.json`
        await writeFile(join(dir, file), JSON.stringify({ format: 'axis/1', tool: tool.id, preset: item.id }))
        const { code, stderr } = await axis(['render', file, '--svg'])
        assert.equal(code, 0, stderr)
        await tool.prepareFor?.(item.parameters, readToolAsset)
        const direct = tool.run(buildToolRequest(tool, { seed: 1, inputs: { ...defaultToolInputs(tool), ...item.inputs }, parameters: item.parameters })).svg
        assert.equal(await readFile(join(dir, 'out', file.replace('.axis.json', '.svg')), 'utf8'), direct, `${tool.id} ${item.id}`)
        count += 1
      }
    }
    console.log(`  ${count} presets identical`)
  })

  const image = contour.inputs.find((input) => input.kind === 'image')!
  const photoConfig = (name: string, ref: unknown) => writeFile(join(dir, name), JSON.stringify({ format: 'axis/1', tool: 'contour', inputs: { [image.id]: ref } }))
  await copyFile(new URL('../public/samples/table-lamp.jpg', import.meta.url), join(dir, 'photo.jpg'))

  await check('png', async () => {
    const { code, stderr } = await axis(['render', 'a.axis.json', '--png'])
    assert.equal(code, 0, stderr)
    const png = await readFile(join(dir, 'out', 'a.png'))
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1600 * 2, 2000 * 2])
  })

  await check('default output is png', async () => {
    await rm(join(dir, 'out'), { recursive: true, force: true })
    const { code } = await axis(['render', 'a.axis.json'])
    assert.equal(code, 0)
    assert.deepEqual(await readdir(join(dir, 'out')), ['a.png'])
  })

  await check('file photo', async () => {
    await photoConfig('photo.axis.json', { file: 'photo.jpg' })
    const session = await openSession()
    try {
      const loaded = await loadConfig(join(dir, 'photo.axis.json'), () => Promise.resolve(session))
      assert.match(loaded.inputs[image.id], /^upload:/)
    } finally {
      await session.close()
    }
    const { code, stderr } = await axis(['render', 'photo.axis.json', '--svg'])
    assert.equal(code, 0, stderr)
  })

  await check('large photo fits 1800', async () => {
    const width = 4000
    const height = 3000
    const data = Buffer.alloc(width * height * 4, 200)
    await writeFile(join(dir, 'big.jpg'), jpeg.encode({ width, height, data }, 80).data)
    await photoConfig('big.axis.json', { file: 'big.jpg' })
    const session = await openSession()
    try {
      const loaded = await loadConfig(join(dir, 'big.axis.json'), () => Promise.resolve(session))
      const info = getToolImageInfo(loaded.inputs[image.id])!
      assert.deepEqual([info.width, info.height], [1800, 1350])
    } finally {
      await session.close()
    }
  })

  await check('missing file', async () => {
    await rm(join(dir, 'out'), { recursive: true, force: true })
    await photoConfig('missing.axis.json', { file: 'nope.jpg' })
    const { code, stderr } = await axis(['render', 'missing.axis.json'])
    assert.equal(code, 1)
    assert.match(stderr, /nope\.jpg/)
    assert.deepEqual(await readdir(join(dir, 'out')).catch(() => []), [])
  })

  await check('not an image', async () => {
    await writeFile(join(dir, 'notes.txt'), 'hello')
    await photoConfig('notes.axis.json', { file: 'notes.txt' })
    const { code, stderr } = await axis(['render', 'notes.axis.json'])
    assert.equal(code, 1)
    assert.match(stderr, /notes\.txt/)
  })

  await check('from', async () => {
    await rm(join(dir, 'out'), { recursive: true, force: true })
    await photoConfig('chained.axis.json', { from: 'a.axis.json' })
    const { code, stderr } = await axis(['render', 'chained.axis.json', '--svg'])
    assert.equal(code, 0, stderr)
    assert.ok((await readFile(join(dir, 'out', 'chained.svg'), 'utf8')).startsWith('<svg'))
  })

  await check('cycle', async () => {
    await photoConfig('c1.axis.json', { from: 'c2.axis.json' })
    await photoConfig('c2.axis.json', { from: 'c1.axis.json' })
    const { code, stderr } = await axis(['render', 'c1.axis.json', '--svg'])
    assert.equal(code, 1)
    assert.match(stderr, /cycle/)
  })
  const hasFfmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })()
  const timeline = { seconds: 2, fps: 30, tracks: [{ target: range.id, keys: [{ t: 0, value: range.min }, { t: 0.5, value: range.max }] }] }
  await writeFile(join(dir, 'loop.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', timeline }))

  await check('frames', async () => {
    const loaded = await loadConfig(join(dir, 'loop.axis.json'))
    const count = frameCount(loaded.resolved.timeline)
    for (const index of [0, Math.floor(count / 2)]) {
      const at = frameTime(loaded.resolved.timeline, index)
      const frame = evaluateTimeline(contour, loaded.resolved.timeline, { seed: 1, parameters: loaded.resolved.parameters }, at)
      const direct = applyCamera(contour.run(buildToolRequest(contour, { seed: frame.seed, inputs: loaded.inputs, parameters: frame.parameters })).svg, frame.camera)
      assert.equal(await renderSvg(loaded.resolved, loaded.inputs, at), direct)
    }
  })

  if (!hasFfmpeg) {
    console.log('skip mp4: ffmpeg not found')
  } else {
    await check('mp4', async () => {
      const { code, stderr } = await axis(['render', 'loop.axis.json', '--mp4'])
      assert.equal(code, 0, stderr)
      const probe = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'json', join(dir, 'out', 'loop.mp4')], { encoding: 'utf8' }),
      ).streams[0]
      const size = videoSize(1600, 2000)
      assert.deepEqual([probe.codec_name, probe.width, probe.height, Number(probe.nb_read_frames)], ['h264', size.width, size.height, frameCount(timeline)])
    })

    await check('mp4 at 16:9', async () => {
      await withRatios('contour', ['4:5', '16:9'], async () => {
        await writeFile(join(dir, 'loop-wide.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', timeline, canvas: { width: 2844, height: 1600 } }))
        const { code, stderr } = await axis(['render', 'loop-wide.axis.json', '--mp4'])
        assert.equal(code, 0, stderr)
        const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', join(dir, 'out', 'loop-wide.mp4')], { encoding: 'utf8' })).streams[0]
        assert.deepEqual([probe.width, probe.height], [1920, 1080])
      })
    })

    await check('mp4 needs tracks', async () => {
      const { code, stderr } = await axis(['render', 'a.axis.json', '--mp4'])
      assert.equal(code, 1)
      assert.match(stderr, /no tracks/)
    })
  }
  await check('render reports warnings', async () => {
    await writeFile(join(dir, 'warn.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', parameters: { [range.id]: '26' } }))
    const { code, stderr } = await axis(['render', 'warn.axis.json', '--svg'])
    assert.equal(code, 0)
    assert.match(stderr, new RegExp(`warn\\.axis\\.json: warning parameters\\.${range.id.replace('.', '\\.')}`))
    await writeFile(join(dir, 'warn-down.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', inputs: { [image.id]: { from: 'warn.axis.json' } } }))
    const chained = await axis(['render', 'warn-down.axis.json', '--svg'])
    assert.equal(chained.code, 0, chained.stderr)
    assert.match(chained.stderr, /warn\.axis\.json: warning/)
  })

  await check('new writes paths relative to the configuration', async () => {
    const { code, stderr } = await axis(['new', 'contour', '--set', `${image.id}=photo.jpg`, '-o', join('sub', 'n.axis.json')])
    assert.equal(code, 0, stderr)
    const written = JSON.parse(await readFile(join(dir, 'sub', 'n.axis.json'), 'utf8'))
    assert.deepEqual(written.inputs[image.id], { file: join('..', 'photo.jpg') })
    const chained = await axis(['new', 'contour', '--set', `${image.id}=from:a.axis.json`, '-o', join('sub', 'm.axis.json')])
    assert.equal(chained.code, 0, chained.stderr)
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'sub', 'm.axis.json'), 'utf8')).inputs[image.id], { from: join('..', 'a.axis.json') })
    const rendered = await axis(['render', join('sub', 'n.axis.json'), '--svg'])
    assert.equal(rendered.code, 0, rendered.stderr)
  })

  await check('new --canvas writes an offered ratio', async () => {
    await withRatios('contour', ['4:5', '16:9'], async () => {
      const { code, stderr } = await axis(['new', 'contour', '--canvas', '16:9', '-o', 'wide.axis.json'])
      assert.equal(code, 0, stderr)
      assert.deepEqual(JSON.parse(await readFile(join(dir, 'wide.axis.json'), 'utf8')).canvas, { width: 2844, height: 1600 })
      const rendered = await axis(['render', 'wide.axis.json', '--svg'])
      assert.equal(rendered.code, 0, rendered.stderr)
      const svg = await readFile(join(dir, 'out', 'wide.svg'), 'utf8')
      assert.equal(svg, contour.run(buildToolRequest(contour, { seed: 1, inputs: defaultToolInputs(contour), ratio: '16:9' })).svg)
      assert.ok(svg.includes('width="2844" height="1600"'))
    })
  })

  await check('new --canvas refuses what the procedure does not offer', async () => {
    await withRatios('contour', ['4:5'], async () => {
      const { code, stderr } = await axis(['new', 'contour', '--canvas', '16:9', '-o', 'no.axis.json'])
      assert.equal(code, 1)
      assert.match(stderr, /canvas/)
      assert.ok(stderr.includes('1600×2000 (4:5)'), stderr)
      assert.equal(await readFile(join(dir, 'no.axis.json')).then(() => true, () => false), false)
    })
  })

  await check('new --canvas refuses an unknown ratio', async () => {
    const { code, stderr } = await axis(['new', 'contour', '--canvas', '2:1', '-o', 'odd.axis.json'])
    assert.equal(code, 1)
    assert.match(stderr, /--canvas takes/)
  })

  await check('new --canvas at the default writes no canvas', async () => {
    const { code, stderr } = await axis(['new', 'contour', '--canvas', '4:5', '-o', 'tall.axis.json'])
    assert.equal(code, 0, stderr)
    assert.ok(!('canvas' in JSON.parse(await readFile(join(dir, 'tall.axis.json'), 'utf8'))))
  })

  await check('describe lists ratios', async () => {
    const described = JSON.parse((await axis(['describe', 'contour'])).stdout)
    assert.deepEqual(described.ratios.map((r: { ratio: string }) => r.ratio), toolRatios(contour))
    for (const entry of described.ratios) assert.deepEqual({ width: entry.width, height: entry.height }, RATIO_SIZES[entry.ratio as RatioId])
  })

  await check('png at 9:16', async () => {
    await withRatios('contour', ['4:5', '9:16'], async () => {
      await writeFile(join(dir, 'tall916.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', canvas: { width: 1600, height: 2844 } }))
      const { code, stderr } = await axis(['render', 'tall916.axis.json', '--png'])
      assert.equal(code, 0, stderr)
      const png = await readFile(join(dir, 'out', 'tall916.png'))
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3200, 5688])
    })
  })

  await check('from across ratios', async () => {
    await withRatios('subject-mask', ['4:5', '16:9'], async () => {
      await writeFile(join(dir, 'up.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'subject-mask', canvas: { width: 2844, height: 1600 } }))
      await photoConfig('down.axis.json', { from: 'up.axis.json' })
      const session = await openSession()
      try {
        const loaded = await loadConfig(join(dir, 'down.axis.json'), () => Promise.resolve(session))
        const info = getToolImageInfo(loaded.inputs[image.id])!
        assert.equal(info.width, 1800)
        assert.ok(Math.abs(info.height - 1013) <= 1, String(info.height))
      } finally {
        await session.close()
      }
      const { code, stderr } = await axis(['render', 'down.axis.json', '--svg'])
      assert.equal(code, 0, stderr)
    })
  })

  await check('mp4 without ffmpeg', async () => {
    const path = process.env.PATH
    process.env.PATH = '/nonexistent'
    try {
      const { code, stderr } = await axis(['render', 'loop.axis.json', '--mp4'])
      assert.equal(code, 1)
      assert.match(stderr, /ffmpeg not found/)
    } finally {
      process.env.PATH = path
    }
  })

  // --- Spot separation ---
  const sepDir = join(dir, 'sep')
  await mkdir(sepDir, { recursive: true })
  const decoder = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
  const decodePage = await decoder.newPage()
  /** RGBA pixels of a PNG, decoded in Chromium. */
  const decode = async (bytes: Uint8Array) =>
    new Uint8Array(
      Buffer.from(
        await decodePage.evaluate(async (base64) => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')!
          context.drawImage(bitmap, 0, 0)
          const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
          let binary = ''
          for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000))
          return btoa(binary)
        }, Buffer.from(bytes).toString('base64')),
        'base64',
      ),
    )
  const sepConfig = (name: string, extra: Record<string, unknown>) => writeFile(join(sepDir, `${name}.axis.json`), JSON.stringify({ format: 'axis/1', tool: 'contour', ...extra }))
  const outFiles = async () => (await readdir(join(sepDir, 'out')).catch(() => [] as string[])).sort()

  try {
    await check('separation png', async () => {
      await sepConfig('s', { output: { separation: {} } })
      const { code, stdout, stderr } = await axis(['render', join(sepDir, 's.axis.json'), '--png'])
      assert.equal(code, 0, stderr)
      // Contour's default draws ink and one accent line: two plates, never the background.
      assert.deepEqual(await outFiles(), ['s.plate-accent.png', 's.plate-ink.png', 's.png'])
      assert.match(stdout, /s\.png\n/)
      assert.match(stdout, /s\.plate-ink\.png\n/)
      for (const name of await outFiles()) {
        const png = await readFile(join(sepDir, 'out', name))
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1600 * 2, 2000 * 2], name)
      }
      const plate = await decode(await readFile(join(sepDir, 'out', 's.plate-ink.png')))
      for (let i = 0; i < plate.length; i += 4) {
        if (plate[i] !== plate[i + 1] || plate[i] !== plate[i + 2] || plate[i + 3] !== 255) throw new Error(`plate pixel ${i / 4} is not grey`)
      }
    })

    await check('separation at every ratio', async () => {
      for (const ratio of toolRatios(contour)) {
        const size = RATIO_SIZES[ratio]
        const name = `r${ratio.replace(':', 'x')}`
        await sepConfig(name, { canvas: size, output: { png: { scale: 1 }, separation: {} } })
        const out = join(sepDir, 'ratios', name)
        const { code, stderr } = await axis(['render', join(sepDir, `${name}.axis.json`), '--png', '--out', out])
        assert.equal(code, 0, stderr)
        const files = (await readdir(out)).sort()
        assert.ok(files.some((file) => file.includes('.plate-')), `${ratio}: no plates in ${files.join(', ')}`)
        for (const file of files) {
          const png = await readFile(join(out, file))
          assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size.width, size.height], `${ratio} ${file}`)
        }
      }
    })

    await check('separation off writes no plates', async () => {
      await rm(join(sepDir, 'out'), { recursive: true, force: true })
      await sepConfig('s', {})
      assert.equal((await axis(['render', join(sepDir, 's.axis.json'), '--png'])).code, 0)
      assert.deepEqual(await outFiles(), ['s.png'])
    })

    await check('separation off removes the old plates', async () => {
      await sepConfig('s', { output: { separation: {} } })
      assert.equal((await axis(['render', join(sepDir, 's.axis.json'), '--png'])).code, 0)
      await sepConfig('s', {})
      assert.equal((await axis(['render', join(sepDir, 's.axis.json'), '--png'])).code, 0)
      assert.deepEqual(await outFiles(), ['s.png'])
    })

    await check('separation deterministic', async () => {
      await rm(join(sepDir, 'out'), { recursive: true, force: true })
      await sepConfig('s', { output: { separation: { inks: { ink: 'blue' } } } })
      await axis(['render', join(sepDir, 's.axis.json'), '--png'])
      const first = await Promise.all((await outFiles()).map((name) => readFile(join(sepDir, 'out', name))))
      await axis(['render', join(sepDir, 's.axis.json'), '--png'])
      const second = await Promise.all((await outFiles()).map((name) => readFile(join(sepDir, 'out', name))))
      assert.equal(first.length, 3)
      first.forEach((bytes, i) => assert.ok(bytes.equals(second[i]), `file ${i} differs`))
    })

    await check('separation halftone', async () => {
      await rm(join(sepDir, 'out'), { recursive: true, force: true })
      await sepConfig('s', { output: { separation: { halftone: true } } })
      assert.equal((await axis(['render', join(sepDir, 's.axis.json'), '--png'])).code, 0)
      const plate = await decode(await readFile(join(sepDir, 'out', 's.plate-ink.png')))
      for (let i = 0; i < plate.length; i += 4) if (plate[i] !== 0 && plate[i] !== 255) throw new Error(`plate pixel ${i / 4} is ${plate[i]}`)
    })

    await check('photo premap', async () => {
      const chair = { format: 'axis/1', tool: 'subject-mask', preset: 'map-chair', parameters: { 'post.gradientMap': 0 } }
      await writeFile(join(sepDir, 'chair.axis.json'), JSON.stringify({ ...chair, output: { separation: {} } }))
      assert.equal((await axis(['render', join(sepDir, 'chair.axis.json'), '--svg'])).code, 0)
      assert.ok((await readFile(join(sepDir, 'out', 'chair.svg'), 'utf8')).includes('k2="1"'))
      await writeFile(join(sepDir, 'chair.axis.json'), JSON.stringify(chair))
      assert.equal((await axis(['render', join(sepDir, 'chair.axis.json'), '--svg'])).code, 0)
      assert.ok(!(await readFile(join(sepDir, 'out', 'chair.svg'), 'utf8')).includes('k2="1"'))
    })

    await check('separation follows an animated palette', async () => {
      const paletteTrack = { target: 'palette.preset', keys: [{ t: 0, value: 'studio-white' }, { t: 0.5, value: 'night-brass' }] }
      await sepConfig('pal', { timeline: { seconds: 2, fps: 30, tracks: [paletteTrack] }, output: { separation: {} } })
      const loaded = await loadConfig(join(sepDir, 'pal.axis.json'))
      const at = (t: number) => evaluateTimeline(contour, loaded.resolved.timeline, { seed: 1, parameters: loaded.resolved.parameters }, t)
      for (const t of [0, 0.5]) {
        const frame = buildToolRequest(contour, { seed: 1, parameters: at(t).parameters })
        assert.deepEqual(separationOptions(loaded.resolved, 1, t)!.palette, frame.palette, `palette at t=${t}`)
      }
      assert.notDeepEqual(separationOptions(loaded.resolved, 1, 0)!.palette, separationOptions(loaded.resolved, 1, 0.5)!.palette)
    })

    await check('loop seed fixed', async () => {
      const seedTrack = { target: SEED_TRACK, keys: [{ t: 0, value: 5 }, { t: 0.5, value: 9 }] }
      await sepConfig('loop', { seed: 5, timeline: { ...timeline, tracks: [...timeline.tracks, seedTrack] }, output: { separation: {} } })
      const loaded = await loadConfig(join(sepDir, 'loop.axis.json'))
      for (const t of [0, 0.25, 0.5]) assert.equal(separationOptions(loaded.resolved, 1, t)!.seed, 5, `seed at t=${t}`)
      assert.equal(separationOptions((await loadConfig(join(dir, 'loop.axis.json'))).resolved, 1), null)
      const video = await readFile(new URL('../cli/video.ts', import.meta.url), 'utf8')
      assert.match(video, /separationOptions\(resolved, /)
      if (hasFfmpeg) {
        await rm(join(sepDir, 'out'), { recursive: true, force: true })
        const { code, stderr } = await axis(['render', join(sepDir, 'loop.axis.json'), '--mp4'])
        assert.equal(code, 0, stderr)
        assert.deepEqual(await outFiles(), ['loop.mp4'])
      }
    })
  } finally {
    await decoder.close()
  }
} finally {
  await rm(dir, { recursive: true, force: true })
  await rm(elsewhere, { recursive: true, force: true })
}
