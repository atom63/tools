/*
 * The sheet a finished page is printed on. It comes last, after the effects, and lies still while the page moves.
 * A paper sets the stock and how ink behaves on it; the page keeps its own colours. The numbers in the shader are
 * for a page 1200 units across its short side, so a preview, a still at any scale and a video look the same.
 */

/** The papers, each with the colour of its bare stock. The shader knows them by their place here. */
export const PAPERS = {
  riso: '#f3efe2',
  xuan: '#f1e9d6',
  map: '#ece5d2',
  newsprint: '#e6dec9',
  copier: '#dcdcd6',
  cotton: '#f4f1ea',
  paste: '#e2ddd0',
  screen: '#f5f2ea',
  board: '#aeaaa0',
  black: '#1d1c1d',
  laid: '#f0e9d9',
  corrugated: '#c49f73',
  thermal: '#efeef0',
  carbon: '#ede7d5',
  blueprint: '#26527d',
  form: '#f4f3ea',
  gold: '#f1e6cd',
  pearl: '#f6f3ee',
} as const

export type PaperKind = keyof typeof PAPERS
export const PAPER_KINDS = Object.keys(PAPERS) as PaperKind[]

export interface PaperValues {
  kind: PaperKind
  /** How strong its marks are; at 0 only the stock's colour and its printed edge are left. */
  amount: number
  /** Another number is another sheet of the same paper. */
  seed: number
}

export const PAPER_AMOUNT = { min: 0, max: 2, step: 0.05, value: 1 }
export const PAPER_SEED = { min: 1, max: 9999, value: 1 }

/** Papers printed sheet by sheet with their own inks: a coloured ground is ink on them, not the colour of the sheet. */
const PRINTED: readonly PaperKind[] = ['riso', 'map', 'paste', 'screen', 'board', 'corrugated']
/** Papers that are what they are, whatever the page's ground; all but the black one bring their own ink too. */
const OWN: readonly PaperKind[] = ['black', 'thermal', 'carbon', 'blueprint']
/** Papers dyed in the page's ground, however dark. */
const DYED: readonly PaperKind[] = ['gold']

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)

/**
 * What the shader is given. On a light ground the sheet itself has the ground's colour, warmed by the stock; any
 * other ground is printed, and what is white on the page is bare stock.
 */
export function paperUniforms({ kind, amount, seed }: PaperValues, page: { width: number; height: number; background: string; ink: string }, trim = 0): Record<string, number[]> {
  const ground = channels(page.background)
  const stock = channels(PAPERS[kind])
  const light = 0.299 * ground[0] + 0.587 * ground[1] + 0.114 * ground[2]
  const plain = Math.max(...ground) - Math.min(...ground) < 0.12
  const bare = DYED.includes(kind) || (!OWN.includes(kind) && light > (plain ? 0.7 : 0.6) && (plain || !PRINTED.includes(kind)))
  const most = Math.max(...stock)
  return {
    uPage: [page.width, page.height],
    uGround: ground,
    uInk: channels(page.ink),
    // Even a black dye leaves a sheet that can be seen.
    uStock: bare ? ground.map((value, index) => Math.min((Math.max(value, DYED.includes(kind) ? 0.1 : 0) * stock[index]) / most, stock[index])) : stock,
    uWhite: bare ? ground : [1, 1, 1],
    uPaper: [PAPER_KINDS.indexOf(kind), amount, seed],
    uTrim: [trim, 0],
  }
}
