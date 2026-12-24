import { fetchToolAsset } from '../tools/assets'

const FACES = [
  { family: 'Geist', path: 'fonts/Geist-Variable.woff2' },
  { family: 'Geist Mono', path: 'fonts/GeistMono-Variable.woff2' },
]

function base64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

let loading: Promise<string> | undefined

/**
 * `@font-face` rules with Geist and Geist Mono inlined as data URLs, for the "With UI" loop
 * frames: an SVG rasterised through an image cannot reach the page's web fonts.
 */
export function loadFrameFontCss() {
  loading ??= Promise.all(FACES.map(async (face) => `@font-face{font-family:'${face.family}';src:url(data:font/woff2;base64,${base64(await fetchToolAsset(face.path))}) format('woff2');font-weight:100 900;}`))
    .then((rules) => rules.join(''))
    .catch((error: unknown) => {
      loading = undefined
      throw error
    })
  return loading
}
