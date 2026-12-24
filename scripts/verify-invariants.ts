/**
 * The studio's implicit invariants, checked exhaustively over their finite domains (every frame count, every
 * seconds × seconds change, every tool parameter, every salt) or by bounded model checking (the render pool).
 * docs/INVARIANTS.md lists each one, why it holds and the counterexamples that were fixed.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfig } from '../src/config/resolve'
import { createBlendedRng, createRng } from '../src/engine/rng'
import { validateToolSearch } from '../src/lib/routes'
import { tools } from '../src/tools'
import { cameraBetween, cameraRect, formatCamera, MAX_CAMERA_ZOOM, parseCamera, settle } from '../src/tools/camera'
import { defaultRatio, toolRatios } from '../src/tools/ratios'
import { MAX_SEED, normalizeSeed, toolRng } from '../src/tools/seed'
import {
  applyEase,
  CAMERA_TRACK,
  EASES,
  evaluateTimeline,
  frameCount,
  frameTime,
  MAX_TIMELINE_FRAMES,
  parameterValueAt,
  pushInTrack,
  SEED_TRACK,
  seedAt,
  setSeconds,
  snapTime,
  TIMELINE_FPS,
  TIMELINE_SECONDS,
  videoSize,
  type Ease,
  type Keyframe,
  type Timeline,
  type Track,
} from '../src/tools/timeline'
import type { ParameterDefinition, ParameterValue } from '../src/engine/parameterSchema'
import { checkPool } from './invariants/pool-model'

const failures: string[] = []
let count = 0
async function check(name: string, fn: () => void | Promise<void>) {
  count += 1
  try {
    await fn()
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
function assert(value: unknown, message = 'assertion failed'): asserts value {
  if (!value) throw new Error(message)
}

const EASE_IDS = EASES.map((ease) => ease.value)
const timelineOf = (frames: number): Timeline => ({ seconds: frames / TIMELINE_FPS, fps: TIMELINE_FPS, tracks: [] })
const ALL_COUNTS = Array.from({ length: MAX_TIMELINE_FRAMES - 1 }, (_, index) => index + 2)

function validValue(definition: ParameterDefinition, value: unknown) {
  if (definition.kind === 'range') return typeof value === 'number' && Number.isFinite(value) && value >= definition.min && value <= definition.max
  if (definition.kind === 'select') return typeof value === 'string' && definition.options.includes(value)
  return typeof value === 'boolean'
}

function onStep(definition: ParameterDefinition, value: unknown) {
  if (definition.kind !== 'range' || typeof value !== 'number') return true
  const k = (value - definition.min) / definition.step
  return Math.abs(k - Math.round(k)) < 1e-6
}

// ---------------------------------------------------------------------------------------------------------------
// Random numbers and seeds
// ---------------------------------------------------------------------------------------------------------------

await check('rng: int(min, max) stays in range at the largest draw, for every span up to 2^53', () => {
  // next() is k / 2^32 with k < 2^32, exactly; the largest is 1 - 2^-32. floor((1 - 2^-32) * n) must be n - 1.
  const top = (2 ** 32 - 1) / 2 ** 32
  assert(top < 1, 'the largest draw is 1')
  for (let bits = 0; bits <= 53; bits += 1) {
    for (const n of [2 ** bits - 1, 2 ** bits, 2 ** bits + 1]) {
      if (n < 1 || n > 2 ** 53) continue
      assert(Math.floor(top * n) <= n - 1, `span ${n}: the top draw lands on max + 1`)
    }
  }
})

await check('rng: blended draws stay in [0, 1) and the ends are the plain seeds', () => {
  for (const amount of [0, 1e-12, 0.25, 0.5, 0.999999, 1]) {
    const blended = createBlendedRng(createRng(3), createRng(4), amount)
    for (let i = 0; i < 2000; i += 1) {
      const x = blended.next()
      assert(x >= 0 && x < 1, `amount ${amount}: draw ${x}`)
    }
  }
  for (const [blend, expected] of [
    [{ to: 9, amount: 0 }, 3],
    [{ to: 9, amount: 1 }, 9],
    [{ to: 9, amount: Number.NaN }, 3],
    [{ to: 9, amount: -1 }, 3],
    [{ to: 9, amount: 2 }, 9],
  ] as const) {
    const a = toolRng(3, blend)
    const b = createRng(expected)
    for (let i = 0; i < 50; i += 1) assert(a.next() === b.next(), `toolRng(3, ${JSON.stringify(blend)}) is not seed ${expected}`)
  }
})

await check('seeds: every salt is an odd multiplier and exact for every seed up to MAX_SEED', () => {
  // An odd multiplier is a bijection mod 2^32 and an exact product stays an integer, so different seeds in
  // [1, MAX_SEED] start different streams.
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (path.endsWith('.ts')) files.push(path)
    }
  }
  walk('src/tools')
  let salts = 0
  for (const file of files) {
    for (const match of readFileSync(file, 'utf8').matchAll(/toolRng\([^)]*\(s\) => s \* (\d+) \+ (\d+)\)/g)) {
      salts += 1
      const multiplier = Number(match[1])
      const offset = Number(match[2])
      assert(multiplier % 2 === 1, `${file}: salt multiplier ${multiplier} is even`)
      assert(multiplier * MAX_SEED + offset < 2 ** 53, `${file}: salt s * ${multiplier} is inexact below MAX_SEED`)
    }
  }
  assert(salts >= 8, `found only ${salts} salts`)
})

await check('seeds: the URL, the studio and a configuration keep seeds in [1, MAX_SEED]', () => {
  for (const raw of ['0', '-3', '1.5', '1e300', String(MAX_SEED + 1), 'NaN', 'x']) assert(validateToolSearch({ seed: raw }).seed === undefined, `?seed=${raw} accepted`)
  assert(validateToolSearch({ seed: String(MAX_SEED) }).seed === MAX_SEED, 'MAX_SEED refused')
  for (const raw of [0, -3, 1e300, Number.NaN, Infinity, MAX_SEED + 1, 2.4]) {
    const seed = normalizeSeed(raw)
    assert(Number.isInteger(seed) && seed >= 1 && seed <= MAX_SEED, `normalizeSeed(${raw}) = ${seed}`)
  }
  const resolved = resolveConfig({ format: 'axis/1', tool: tools[0].id, seed: 1e300 }, tools)
  assert('tool' in resolved && resolved.seed === MAX_SEED, 'a configuration seed of 1e300 is kept')
})

// ---------------------------------------------------------------------------------------------------------------
// The timeline
// ---------------------------------------------------------------------------------------------------------------

await check('timeline: snapTime lands on a frame in [0, 1) and is idempotent, for every frame count', () => {
  for (const frames of ALL_COUNTS) {
    const timeline = timelineOf(frames)
    assert(frameCount(timeline) === frames, `frameCount ${frames}`)
    for (let i = 0; i < frames; i += 1) {
      const t = frameTime(timeline, i)
      assert(snapTime(timeline, t) === t, `${frames} frames: frame ${i} does not snap to itself`)
    }
    for (let k = 0; k <= 4 * frames; k += 1) {
      const t = snapTime(timeline, k / (4 * frames))
      assert(t >= 0 && t < 1, `${frames} frames: snap ${t}`)
      assert(snapTime(timeline, t) === t, `${frames} frames: snapTime is not idempotent at ${t}`)
      const frame = Math.round(t * frames)
      assert(frameTime(timeline, frame) === t, `${frames} frames: snapped ${t} is no frame`)
    }
  }
})

await check('timeline: eases map [0, 1] into [0, 1], start at 0, and all but step end at 1', () => {
  for (const ease of EASE_IDS) {
    let last = -Infinity
    for (let i = 0; i <= 10_000; i += 1) {
      const y = applyEase(ease, i / 10_000)
      assert(y >= 0 && y <= 1, `${ease}(${i / 10_000}) = ${y}`)
      assert(y >= last - 1e-12, `${ease} is not monotone at ${i / 10_000}`)
      last = y
    }
    assert(applyEase(ease, 0) === 0, `${ease}(0) != 0`)
    if (ease !== 'step') assert(Math.abs(applyEase(ease, 1) - 1) < 1e-12, `${ease}(1) != 1`)
  }
})

/** Every placement of up to three keys on a short loop, with every ease, for each track kind. */
function* smallTracks(frames: number, values: ParameterValue[]): Generator<Track> {
  const timeline = timelineOf(frames)
  for (let mask = 1; mask < 1 << frames; mask += 1) {
    const at = Array.from({ length: frames }, (_, i) => i).filter((i) => mask & (1 << i))
    if (at.length > 3) continue
    for (const ease of EASE_IDS) {
      for (let v = 0; v < values.length; v += 1) {
        const keys: Keyframe[] = at.map((frame, index) => ({ t: frameTime(timeline, frame), value: values[(v + index) % values.length], ease: ease as Ease }))
        yield { target: '', keys }
      }
    }
  }
}

await check('timeline: a loop closes (the frame after the last equals frame 0) and keys are hit exactly', () => {
  const definition: ParameterDefinition = { id: 'x', label: 'x', kind: 'range', min: 0, max: 10, step: 1, defaultValue: 0 }
  for (const frames of [2, 3, 5, 8]) {
    const timeline = timelineOf(frames)
    for (const track of smallTracks(frames, [0, 10, 3])) {
      const seam = parameterValueAt(definition, track, 1 - 1e-12) as number
      const start = parameterValueAt(definition, track, 0) as number
      if (track.keys[0].ease !== 'step') assert(Math.abs(seam - start) < 1e-6, `${JSON.stringify(track.keys)}: seam ${seam} vs start ${start}`)
      for (const key of track.keys) {
        const value = parameterValueAt(definition, track, frameTime(timeline, Math.round(key.t * frames)))
        assert(value === key.value, `${JSON.stringify(track.keys)}: key at ${key.t} reads ${value}`)
      }
      for (let i = 0; i < frames * 7; i += 1) {
        const value = parameterValueAt(definition, track, i / (frames * 7)) as number
        assert(value >= 0 && value <= 10, `range value ${value} out of [0, 10]`)
      }
    }
  }
})

await check('timeline: the seed track reads whole seeds at keys and a blend strictly inside (0, 1) between', () => {
  for (const frames of [2, 3, 5, 8]) {
    const timeline = timelineOf(frames)
    for (const track of smallTracks(frames, [1, 2, 9])) {
      for (let i = 0; i < frames * 5; i += 1) {
        const point = seedAt(track, i / (frames * 5))!
        assert(Number.isInteger(point.seed), `seed ${point.seed}`)
        if (point.seedBlend) assert(point.seedBlend.amount > 0 && point.seedBlend.amount < 1 && point.seedBlend.to !== point.seed, `blend ${JSON.stringify(point.seedBlend)}`)
      }
      for (const key of track.keys) {
        const point = seedAt(track, frameTime(timeline, Math.round(key.t * frames)))!
        assert(point.seed === key.value && !point.seedBlend, `seed key ${key.value} reads ${JSON.stringify(point)}`)
      }
    }
  }
})

await check('timeline: a push-in never puts two keys on one frame, at every reachable length', () => {
  for (const seconds of TIMELINE_SECONDS) {
    const timeline: Timeline = { seconds, fps: TIMELINE_FPS, tracks: [] }
    const frames = frameCount(timeline)
    for (let start = 0; start < frames; start += 1) {
      const track = pushInTrack(timeline, '1|0.5|0.5', frameTime(timeline, start))
      assert(new Set(track.keys.map((key) => key.t)).size === 4, `${seconds}s from frame ${start}: keys share a frame`)
    }
  }
})

await check('timeline: changing the length keeps every key on a frame and no two on one frame', () => {
  for (const from of TIMELINE_SECONDS) {
    const before: Timeline = { seconds: from, fps: TIMELINE_FPS, tracks: [] }
    const frames = frameCount(before)
    const keys: Keyframe[] = Array.from({ length: frames }, (_, i) => ({ t: frameTime(before, i), value: i, ease: 'linear' }))
    for (const to of TIMELINE_SECONDS) {
      const after = setSeconds({ ...before, tracks: [{ target: SEED_TRACK, keys }] }, to)
      const ts = after.tracks[0].keys.map((key) => key.t)
      assert(new Set(ts).size === ts.length, `${from}s → ${to}s: two keys on one frame`)
      for (const t of ts) assert(snapTime(after, t) === t, `${from}s → ${to}s: key ${t} is off the frames`)
      assert(ts.length === Math.min(frames, frameCount(after)), `${from}s → ${to}s: kept ${ts.length} keys`)
    }
  }
})

await check('video: sizes are even, at least 2, with the short side at 1080 and the aspect within a pixel', () => {
  for (let w = 1; w <= 4000; w += 37) {
    for (let h = 1; h <= 4000; h += 41) {
      const size = videoSize(w, h)
      assert(size.width % 2 === 0 && size.height % 2 === 0 && size.width >= 2 && size.height >= 2, `${w}×${h} → ${size.width}×${size.height}`)
      assert(Math.min(size.width, size.height) === 1080, `${w}×${h}: short side ${Math.min(size.width, size.height)}`)
      assert(Math.abs(size.width * h - size.height * w) <= 2 * Math.max(w, h), `${w}×${h}: aspect drifts`)
    }
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The camera
// ---------------------------------------------------------------------------------------------------------------

await check('camera: every frame between two keys stays inside the canvas', () => {
  const zooms = [1, 1.00005, 1.3, 2, 3.2, MAX_CAMERA_ZOOM]
  const centres = [0, 0.1, 0.33, 0.5, 0.77, 1]
  const frames = zooms.flatMap((zoom) => centres.flatMap((cx) => centres.map((cy) => settle({ zoom, cx, cy }))))
  const eps = 1e-9
  for (const a of frames) {
    for (const b of frames) {
      for (let i = 0; i <= 20; i += 1) {
        const frame = cameraBetween(a, b, i / 20)
        assert(frame.zoom >= 1 - eps && frame.zoom <= MAX_CAMERA_ZOOM + eps, `zoom ${frame.zoom}`)
        const half = 0.5 / frame.zoom
        assert(frame.cx - half >= -eps && frame.cx + half <= 1 + eps && frame.cy - half >= -eps && frame.cy + half <= 1 + eps, `${JSON.stringify(a)} → ${JSON.stringify(b)} at ${i / 20}: ${JSON.stringify(frame)} leaves the canvas`)
      }
    }
  }
  for (const frame of frames) {
    const rect = cameraRect(frame)
    assert(rect.x >= -eps && rect.y >= -eps && rect.x + rect.w <= 1 + eps && rect.y + rect.h <= 1 + eps, `rect ${JSON.stringify(rect)}`)
    const again = parseCamera(formatCamera(frame))
    assert(Math.abs(again.zoom - frame.zoom) < 1e-4 && Math.abs(again.cx - frame.cx) < 1e-4 && Math.abs(again.cy - frame.cy) < 1e-4, `camera string round trip ${JSON.stringify(frame)}`)
    assert(formatCamera(parseCamera(formatCamera(frame))) === formatCamera(frame), `formatCamera is not a fixed point for ${JSON.stringify(frame)}`)
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The tool catalogue
// ---------------------------------------------------------------------------------------------------------------

await check('catalogue: every default and preset value is valid, on its slider step, and every id is unique', () => {
  for (const tool of tools) {
    const ids = new Set<string>()
    for (const parameter of tool.parameters) {
      assert(!ids.has(parameter.id), `${tool.id}: duplicate parameter ${parameter.id}`)
      ids.add(parameter.id)
      assert(validValue(parameter, parameter.defaultValue), `${tool.id}.${parameter.id}: default ${String(parameter.defaultValue)} is not valid`)
      assert(onStep(parameter, parameter.defaultValue), `${tool.id}.${parameter.id}: default ${String(parameter.defaultValue)} is off the slider's steps`)
      if (parameter.kind === 'range') assert(onStep(parameter, parameter.max), `${tool.id}.${parameter.id}: max is off the slider's steps`)
      if (parameter.kind === 'select') assert(new Set(parameter.options).size === parameter.options.length, `${tool.id}.${parameter.id}: duplicate options`)
    }
    for (const input of tool.inputs) {
      assert(!ids.has(input.id), `${tool.id}: input ${input.id} shares an id`)
      if (input.kind === 'text') assert(input.defaultValue.length >= input.minLength && input.defaultValue.length <= input.maxLength, `${tool.id}.${input.id}: default text length`)
    }
    for (const list of [tool.palettes, tool.presets]) assert(new Set(list.map((item) => item.id)).size === list.length, `${tool.id}: duplicate preset or palette id`)
    for (const preset of tool.presets) {
      for (const [id, value] of Object.entries(preset.parameters)) {
        const parameter = tool.parameters.find((item) => item.id === id)
        assert(parameter, `${tool.id}/${preset.id}: unknown parameter ${id}`)
        assert(validValue(parameter, value), `${tool.id}/${preset.id}: ${id}=${String(value)} is not valid`)
        assert(onStep(parameter, value), `${tool.id}/${preset.id}: ${id}=${String(value)} is off the slider's steps`)
      }
      for (const [id, value] of Object.entries(preset.inputs)) {
        const input = tool.inputs.find((item) => item.id === id)
        if (input?.kind === 'text') assert(value.length >= input.minLength && value.length <= input.maxLength, `${tool.id}/${preset.id}: ${id} length ${value.length}`)
      }
    }
    if (tool.loopDefault) {
      const parameter = tool.parameters.find((item) => item.id === tool.loopDefault!.parameterId)
      assert(parameter?.kind === 'range' && validValue(parameter, tool.loopDefault.to), `${tool.id}: loopDefault`)
    }
    assert(toolRatios(tool).includes(defaultRatio(tool)), `${tool.id}: default ratio is not offered`)
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The configuration boundary: whatever a file says, every frame a timeline asks for is a valid run
// ---------------------------------------------------------------------------------------------------------------

/** Hostile values a hand-edited file may hold where a key value, t or ease goes. */
const JUNK: unknown[] = [null, true, false, 0, -1, 0.5, 1, 1.5, 7, 1e300, -1e300, 'x', '', '1|0.5|0.5', 'label', [], {}, [1, 2]]

function frameIsValid(tool: (typeof tools)[number], frame: ReturnType<typeof evaluateTimeline>) {
  assert(Number.isInteger(frame.seed) && frame.seed >= 1 && frame.seed <= MAX_SEED, `seed ${frame.seed}`)
  if (frame.seedBlend) {
    const { to, amount } = frame.seedBlend
    assert(Number.isInteger(to) && to >= 1 && to <= MAX_SEED && amount > 0 && amount < 1, `blend ${JSON.stringify(frame.seedBlend)}`)
  }
  for (const parameter of tool.parameters) assert(validValue(parameter, frame.parameters[parameter.id]), `${parameter.id} = ${JSON.stringify(frame.parameters[parameter.id])}`)
  if (frame.camera !== undefined) assert(/^[\d.]+\|[\d.]+\|[\d.]+$/.test(frame.camera), `camera ${frame.camera}`)
}

await check('config: no file makes a timeline frame with an invalid parameter, seed or blend, or makes it throw', () => {
  const rng = createRng(63)
  for (const tool of tools) {
    const targets = [SEED_TRACK, CAMERA_TRACK, ...tool.parameters.map((parameter) => parameter.id)]
    const values = (target: string): unknown[] => {
      const parameter = tool.parameters.find((item) => item.id === target)
      return [...JUNK, ...(parameter?.kind === 'select' ? parameter.options : []), ...(parameter?.kind === 'range' ? [parameter.min, parameter.max] : [])]
    }
    for (let n = 0; n < 300; n += 1) {
      const tracks = Array.from({ length: rng.int(1, 3) }, () => {
        const target = rng.chance(0.9) ? rng.pick(targets) : rng.pick(JUNK)
        const keys = rng.chance(0.95)
          ? Array.from({ length: rng.int(0, 4) }, () =>
              rng.chance(0.9) ? { t: rng.chance(0.7) ? rng.int(0, 11) / 12 : rng.pick(JUNK), value: rng.pick(values(String(target))), ease: rng.chance(0.7) ? rng.pick(EASE_IDS) : rng.pick(JUNK) } : rng.pick(JUNK),
            )
          : rng.pick(JUNK)
        return { target, keys }
      })
      const config = { format: 'axis/1', tool: tool.id, seed: rng.chance(0.8) ? rng.int(1, 50) : rng.pick(JUNK), timeline: { seconds: rng.pick([2, 4, 0.01, 1e6]), fps: rng.pick([30, 1, 0.5, 120]), tracks } }
      const resolved = resolveConfig(config, tools)
      assert('tool' in resolved, `${tool.id}: ${JSON.stringify(config)} rejected: ${JSON.stringify(resolved.issues)}`)
      const frames = frameCount(resolved.timeline)
      for (let i = 0; i < Math.min(frames, 24); i += 1) {
        try {
          frameIsValid(tool, evaluateTimeline(tool, resolved.timeline, { seed: resolved.seed, parameters: resolved.parameters }, frameTime(resolved.timeline, i)))
        } catch (error) {
          throw new Error(`${tool.id} ${JSON.stringify(config.timeline)} frame ${i}: ${(error as Error).message}`, { cause: error })
        }
      }
      for (const track of resolved.timeline.tracks) {
        const ts = track.keys.map((key) => key.t)
        assert(new Set(ts).size === ts.length && ts.every((t) => snapTime(resolved.timeline, t) === t), `${tool.id}: keys off the frames or sharing one`)
      }
    }
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The render pool: bounded model check of every interleaving
// ---------------------------------------------------------------------------------------------------------------

await check('render pool: safety and liveness over every interleaving of up to 5 events and 3 jobs', async () => {
  const result = await checkPool({ depth: Number(process.env.POOL_DEPTH ?? 5), jobs: 3, crashes: 1, sizes: [1, 2, 3] })
  assert(result.violations.length === 0, `${result.violations.length} violations in ${result.states} states:\n  ${result.violations.slice(0, 5).join('\n  ')}`)
  console.log(`  render pool: ${result.states} states, no violation`)
})

if (failures.length) {
  console.error(`${failures.length} of ${count} invariant checks failed:\n${failures.map((failure) => `✗ ${failure}`).join('\n')}`)
  process.exit(1)
}
console.log(`${count} invariant checks passed`)
