import { Skeleton } from '@atom63/ui-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useI18n } from '../i18n/context'
import { composePage, prepareText } from '../page/render'
import { resolvePage } from '../page/resolve'
import { tools } from '../tools'
import { fetchToolAsset } from '../tools/assets'
import { TypeDrawer } from '../tools/layout/type/setter'
import type { TextStyle } from './textStyles'

/** The width of a sample's column, CSS px. */
const COLUMN = 104

/** A text style's words, set by the page's own typesetter in the interface's text colour. */
export function TextSample({ of: style }: { of: TextStyle }) {
  const { t } = useI18n()
  const text = t(style.words)
  const [ready, setReady] = useState('')
  const page = useMemo(() => {
    const px = style.set.size! / style.shown
    const side = Math.round(COLUMN * px)
    const result = resolvePage({ format: 'axis/2', elements: [{ id: 'sample', text, ...style.set, frame: { x: 0, y: 0, w: side, h: side } }] }, tools)
    return 'elements' in result ? { result, px } : undefined
  }, [style, text])

  useEffect(() => {
    if (!page) return
    let cancelled = false
    prepareText(page.result, fetchToolAsset).then(
      () => {
        if (!cancelled) setReady(text)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [page, text])

  const drawn = useMemo(() => {
    if (!page || ready !== text) return undefined
    const [layer] = composePage(page.result, {}).layers
    if (layer?.kind !== 'text') return undefined
    const drawer = new TypeDrawer()
    const body = layer.runs.map((run) => drawer.draw(run, 'currentColor')).join('')
    return { box: layer.box, html: `<defs>${drawer.defsSvg()}</defs>${body}` }
  }, [page, ready, text])

  if (!page || !drawn) return <Skeleton className="library-text__waiting" />
  const { x, y, w, h } = drawn.box
  return (
    // eslint-disable-next-line atom63/no-inline-style -- the width its words take, as a custom property
    <span className="library-text__sample" style={{ '--sample-w': `${w / page.px}px` } as CSSProperties}>
      <svg viewBox={`${x} ${y} ${w} ${h}`} aria-hidden dangerouslySetInnerHTML={{ __html: drawn.html }} />
    </span>
  )
}
