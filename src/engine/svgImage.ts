/** Past this many characters a picture is left as it was written: reading it would cost what it saves. */
const LONGEST = 16_000_000

/**
 * The same picture with every plain outline that is used again written out where it stands. A browser builds a tree of
 * its own for each `<use>`: a page of ten thousand small characters took it one to two seconds to show, and a quarter
 * of a second like this. For what is shown or drawn on a canvas; a file that is saved keeps its short form.
 */
export function writtenOut(svg: string): string {
  const outlines = new Map(Array.from(svg.matchAll(/<path id="([^"]+)" (d="[^"]*") ?\/>/g), ([, id, d]) => [id, d]))
  if (!outlines.size) return svg
  let length = svg.length
  const written = svg.replace(/<use href="#([^"]+)"([^>]*?) ?\/>/g, (use, id: string, rest: string) => {
    const d = outlines.get(id)
    if (!d || length > LONGEST || /\s[xy]=/.test(rest)) return use
    length += d.length
    return `<path ${d}${rest} />`
  })
  return length > LONGEST ? svg : written
}

/** The address an image element loads the picture from; the caller lets go of it. */
export const svgImageUrl = (svg: string) => URL.createObjectURL(new Blob([writtenOut(svg)], { type: 'image/svg+xml;charset=utf-8' }))
