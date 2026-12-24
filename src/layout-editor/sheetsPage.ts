import type { AxisPage, SheetPage, TextElement } from '../page/types'

/** Half the sheet's height that a side's word has, and the fold that closes the two halves on each other. */
const HALF = 948

/** A thin sheet with a word on each side, one behind the other once it is folded. */
function sheet(front: 'quiet' | 'loud', seed: number): SheetPage {
  const at = (word: typeof front) => (front === 'quiet' ? 0 : HALF) + (word === 'quiet' ? 0 : front === 'quiet' ? HALF : -HALF)
  const quiet: TextElement = { id: 'quiet', text: 'Quiet', face: 'italic', size: 745, leading: 1, frame: { x: 40, y: at('quiet'), w: 1520, h: HALF }, align: 'center', anchor: 'center' }
  const loud: TextElement = { id: 'loud', text: 'Loud', face: 'hostBold', size: 760, leading: 1, tracking: -50, frame: { x: -40, y: at('loud'), w: 1680, h: HALF }, align: 'center', anchor: 'center', side: 'back' }
  return {
    canvas: '9:16',
    palette: 'studio-white',
    mono: true,
    paper: { kind: 'cotton', amount: 1.2 },
    fold: { lines: [{ at: HALF, depth: HALF }] },
    wear: { dirt: 0.3, wear: 0.55, sheen: 0.4, seed },
    elements: [quiet, loud],
  }
}

/** Two folded sheets on black, held together with tape: one front up, the other turned over. Its two words are the design, in every language. */
export function sheetsPage(): AxisPage {
  const lies = (y: number) => ({ x: 140, y, w: 1320, h: 782 })
  return {
    format: 'axis/2',
    canvas: '3:4',
    palette: 'ref-black-white',
    sheets: { quiet: sheet('quiet', 1), loud: sheet('loud', 3) },
    elements: [
      { id: 'front', sheet: 'quiet', frame: lies(258) },
      { id: 'back', sheet: 'loud', flip: true, frame: lies(1094) },
      { id: 'tape', tool: 'tape', parameters: { 'tape.kind': 'duct' }, frame: { x: 800, y: 1020, w: 400, h: 104 } },
    ],
    overrides: { front: { rotate: 1.2 }, back: { rotate: -1.8 }, tape: { rotate: 86 } },
  }
}
