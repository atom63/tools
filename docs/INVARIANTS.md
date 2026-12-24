# Invariants

What the studio assumes without saying so, and how each assumption is held. `npm run verify:invariants`
(`scripts/verify-invariants.ts`, in CI and `check:all`) checks every item marked **checked**: exhaustively over a
finite domain where there is one (every frame count, every length change, every parameter of every tool, every
salt), by bounded model checking for the render pool, and by a seeded fuzz of hostile files for the configuration
boundary. Properties guarded by past bug fixes (layout solver rules, photo-slice, gradient map, separation, contour,
sign wall, determinism, EDT) are property tests in their own runner and are not repeated here.

Status: **proved** (an argument that covers every input, plus a check), **checked** (exhaustive or model-checked
over a stated bound), **fixed** (a counterexample was found and the code changed), **by construction**, **open**.

## Random numbers and seeds (`src/engine/rng.ts`, `src/tools/seed.ts`)

| # | Invariant | Status | Why |
|---|---|---|---|
| R1 | `next()` is in [0, 1) | proved | `next()` is `k / 2^32` with `k` a 32-bit integer: exact in binary64, at most `1 - 2^-32`. z3 proves it bit-precisely for every 32-bit state (`scripts/invariants/rng-int.smt.py`, needs `pip install z3-solver`; not in CI). |
| R2 | `int(min, max)` is in [min, max] for every whole span up to 2^53 | proved, checked | The exact product `k·n/2^32` is at least `n·2^-32` below `n`; round-to-nearest moves it by at most half an ulp of `n`, `n·2^-53`, so it rounds below `n` and `floor` gives at most `n - 1`. z3 proves this per binade over the grid model of rounding (a bit-blasted binary64 multiply did not finish in 25 min); the check runs the binary64 result at every power of two and its neighbours. |
| R3 | `pick(values)` returns an element | open | Returns `undefined` on an empty array while the type says `T`. Every current call site passes a constant list or a list filtered by glyph coverage that is not empty for any shipped face (all 96 Micrographics select combinations × 10 seeds run without a throw before and after `prepareFor`). Not enforced by types. |
| R4 | A blend at amount 0 is the start seed, at 1 the end seed, and every draw stays in [0, 1) | fixed, checked | A NaN amount passed every guard and made every draw NaN. `toolRng` now reads `!(amount > 0)` as the start seed. |
| R5 | Different seeds give different pictures | fixed, proved | Every tool salt is `s · m + c` with `m` odd (a bijection mod 2^32) and exact while `s · m < 2^53`. That held only below 2^32 (below 3.4·10^9 for Contour's `m = 2 654 435`): seed `s` and `s + 2^32` drew the same picture, and past 2^53 `seed + 1 === seed`, so 换一个 did nothing. Seeds are now `[1, MAX_SEED = 2^31 - 1]` at the URL, the session and the configuration; the check scans every salt for oddness and exactness. |
| R6 | Nearby seeds are not the same stream shifted by a few draws | checked (offline) | mulberry32 steps its state by `C = 0x6d2b79f5`, so seeds whose salts differ by `j·C` share a stream shifted by `j` draws. For every linear salt (Sign Wall hashes its seed instead) and every seed distance up to 2 000 000 the smallest such shift is 80 draws (Contour, distance 1 458 768); all others are over 500. |

## The timeline (`src/tools/timeline.ts`)

| # | Invariant | Status | Why |
|---|---|---|---|
| T1 | `snapTime` lands on a frame in [0, 1) and is idempotent | checked | Every frame count 2..360. |
| T2 | Eases map [0, 1] into [0, 1], monotone, from 0 (and to 1 except `step`) | checked | 10 001 points per ease. |
| T3 | A loop closes at the seam, every key is hit exactly by its frame, and a range track stays inside [min, max] | checked | Every placement of up to three keys on loops of 2, 3, 5 and 8 frames, with every ease. |
| T4 | The seed track gives whole seeds at keys and a blend strictly inside (0, 1) between | checked | Same placements. |
| T5 | Two keys never share a frame and every key sits on a frame | fixed, checked | Changing the loop length kept the old `t`s: after 4 s → 3 s a key at 1/120 sat between frames, the playhead could not land on it, and keying there made a second key a frame away. `setSeconds` now re-snaps keys (keys that meet on one frame merge). Checked for every pair of lengths; a push-in's four keys are distinct at every reachable length. |
| T6 | Video sizes are even, at least 2, with the short side 1080 and the aspect within a pixel | checked | Widths and heights 1..4000. |

## The camera (`src/tools/camera.ts`)

| # | Invariant | Status | Why |
|---|---|---|---|
| C1 | Every frame between two keys is inside the canvas | fixed, proved | The move is a homothety about the keys' fixed point with scale `k` from 1 to `z0/z1`; each view corner moves linearly in `k`, so it is a convex combination of its two end positions, both inside the (convex) canvas. The near-equal-zoom branch held the start zoom while the centre moved to a key of another zoom, so it could leave the canvas (by 1.25·10^-6 of its width); it now interpolates the zoom and settles. Checked over 216 × 216 key pairs × 21 steps. |
| C2 | `formatCamera` ∘ `parseCamera` is a fixed point | checked | |

## The tool catalogue

| # | Invariant | Status | Why |
|---|---|---|---|
| K1 | Every default and preset value is valid and sits on its slider's step; ids are unique; text defaults fit their length bounds | fixed, checked | Glyph Fill's grain default 0.08 and Photo Glyph's preset scale 0.92 were off their 0.05 steps, so a slider could not return to them. Grain and scale now step by 0.01; no picture changes. |

## The configuration boundary (`src/config/resolve.ts`)

| # | Invariant | Status | Why |
|---|---|---|---|
| B1 | Whatever a file says, every frame of its timeline is a valid tool run: each parameter valid for its definition, seeds in [1, MAX_SEED], a blend in (0, 1), no throw | fixed, checked | Track keys were not read at all. Counterexamples, each with zero issues reported: a select keyed to `"bogus"` reached the tool; a seed key of `"x"` gave seed NaN; a `null` key threw in `evaluateTimeline`; two keys at one `t` made the loop glide between them; keys at `t = 7` or `-3`; a seed of 1e300. Keys are now held to what the studio writes (t in [0, 1) on a frame, a valid value, a known ease), with a warning for each one dropped. Checked by 2 700 seeded hostile files. |

## The render pool and worker protocol (`src/render/pool.ts`, `render.worker.ts`)

Model-checked against the real `RenderPool` with fake workers (`scripts/invariants/pool-model.ts`): every
interleaving of schedule (four task kinds), abort, promote, reply (ok or error), one worker crash and dispose, up to
5 events and 3 jobs, for 1, 2 and 3 workers (21 589 states in CI; 68 605 at depth 6 offline). Mutations of `take()`
are caught (S3, S4, S7).

| # | Invariant | Status |
|---|---|---|
| P1 | No more slots than `maxSize` | checked |
| P2 | A worker holds one task until it replies | checked |
| P3 | A stage-lane run only runs on worker 0 | checked |
| P4 | A separation never runs on worker 0 when there are others | checked |
| P5 | A job settles once, with the reply to its own task | checked |
| P6 | A separation never runs on a raster already moved to another thread | fixed, checked |
| P7 | Work-conserving: no idle slot beside a job it may run, no off-stage job waiting for a worker that could start | checked |
| L1 | When the workers answer, every job settles and the queue empties | checked |
| W1 | The worker answers every task exactly once | fixed, by construction |

P6: a separation's raster is transferred to its worker. When a worker fails to start (for example its script 404s
after a deploy in a long-open tab), the pool falls back to the main thread and re-queues what every worker was
running, so a separation in flight on another worker re-ran on a zero-length buffer. Shortest path: schedule a
separation, schedule a stage run, worker 0 fails before its first reply. Such a job now fails once and its caller
asks again.

W1: the worker posted its result inside `then(ok, error)`; a result that cannot be posted (not cloneable, a buffer
listed twice) threw in the `ok` handler, no reply went out, and the slot waited forever. The error handler is now a
`.catch` after it, so it also answers a failed post.

Open: a replacement worker (after a crash) that crashes on its first task counts as "never started", so the whole
pool drops to the main thread for the rest of the session and re-runs that task there.
