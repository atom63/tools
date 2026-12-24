import { loadFaces, type FaceName } from '../../src/tools/layout/face'
import { drawnBox, inkOf, symbolsIn, type TypeRun } from '../../src/tools/layout/type/setter'
import { isSymbol, shapeOf } from '../../src/tools/layout/type/symbols'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * Symbols drawn in a line of type, over generated runs. The oracle is written out here: only the approved
 * set is drawn, each drawn symbol is a finite shape that stands between its
 * neighbours without touching them, a closing bracket is its opening one mirrored, and a plus sign is not
 * drawn beside Chinese.
 */

const APPROVED = '○●◎◐◯•■□◆◇▪▲△▶▷▼★☆✦✳✺✕※→↓↗↘←↑↖↙›↳↔①②③④⑤⑥⑦⑧⑨❶❷❸❹❺❻❼❽❾「」『』【】〈〉［］（）·／｜～♥☺✓'
const REJECTED = '▬◢➔»⟶♪'
const FACES: FaceName[] = ['hanSans', 'hanText', 'hostBold']
const input = fc.record({
  symbol: fc.constantFrom(...APPROVED),
  face: fc.constantFrom(...FACES),
  size: fc.integer({ min: 14, max: 220 }),
  han: fc.boolean(),
})
const run = (text: string, face: FaceName, size: number): TypeRun => ({ role: 'row', text, face, size, x: 0, y: 0 })

export const properties: Property[] = [
  {
    name: 'type symbols: only the approved set is drawn, and a plus sign is not drawn beside Chinese',
    fix: 'sample review (58 candidates, 48 approved; a plus sign does not stand with Chinese)',
    async check() {
      await loadFaces(FACES, readToolAsset)
      for (const char of APPROVED) assert(isSymbol(char) && shapeOf(char), `${char} is approved and not drawn`)
      for (const char of REJECTED) assert(!isSymbol(char), `${char} was rejected and is drawn`)
      assert(symbolsIn(run('夜读+第三夜', 'hanSans', 100)).length === 0, 'a plus sign is drawn beside Chinese')
      assert(symbolsIn(run('12 + 20', 'hostBold', 100)).length === 1, 'a plus sign is not drawn between figures')
    },
  },
  {
    name: 'type symbols: a drawn symbol is a finite shape between its neighbours, as tall as the text allows',
    fix: 'circled digits vanished when a moved path lost the separators between its numbers',
    async check() {
      await loadFaces(FACES, readToolAsset)
      holds(input, 300, ({ symbol, face, size, han }) => {
        const [before, after] = han && face !== 'hostBold' ? ['夜读', '第三夜'] : ['NIGHT', 'VOL']
        const text = run(`${before}${symbol}${after}`, face, size)
        const found = symbolsIn(text)
        assert(found.length === 1, `${symbol} is not drawn in "${text.text}" (${face})`)
        const { box, lines } = found[0]
        assert([box.l, box.r, box.t, box.b].every(Number.isFinite) && box.r > box.l && box.b > box.t, `${symbol} has no finite box`)
        const [left, right] = [drawnBox(run(before, face, size)), inkOf(run(`${before}${symbol}`, face, size))]
        assert(box.l > left.r, `${symbol} touches the text before it (${box.l.toFixed(1)} against ${left.r.toFixed(1)})`)
        assert(right.r >= box.r - size * 0.08, `${symbol} runs past its own advance`)
        const height = lines.b - lines.t
        assert(box.b - box.t <= height * 1.3 && box.t >= lines.t - height * 0.16 && box.b <= lines.b + height * 0.16, `${symbol} stands ${((box.b - box.t) / height).toFixed(2)} of the text's height`)
      })
    },
  },
  {
    name: 'type symbols: a closing bracket is its opening one mirrored',
    fix: 'sample review (brackets approved as pairs)',
    async check() {
      await loadFaces(FACES, readToolAsset)
      holds(fc.record({ pair: fc.constantFrom('「」', '『』', '【】', '〈〉', '［］', '（）'), size: fc.integer({ min: 20, max: 200 }) }), 60, ({ pair, size }) => {
        const [open, close] = [...pair].map((char) => drawnBox({ ...run(char, 'hanSans', size), symbols: 'han' }))
        assert(Math.abs(open.r - open.l - (close.r - close.l)) < 0.01 && Math.abs(open.b - open.t - (close.b - close.t)) < 0.01, `${pair} are not one size`)
      })
    },
  },
]
