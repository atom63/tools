import { Button, Skeleton } from '@atom63/ui-react'
import { Dices } from 'lucide-react'
import { use } from 'react'
import { effectsSupported } from '../effects/browser'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { RATIO_SIZES } from '../tools/ratios'
import { KindTile, KindTiles } from './KindTiles'
import { KindLayerContext } from './kindLayer'
import { useSmallPages, type Look } from './useSmallPages'
import type { LayoutEditor } from './useLayoutEditor'

interface LookTilesProps<K extends string> {
  editor: LayoutEditor
  /** The page's looks to choose from, each by its name. */
  looks: Record<K, Look>
  chosen: K
  /** The chosen look has settings. */
  settled: boolean
  name: (look: K) => string
  onChoose: (look: K) => void
}

/** This page small in each of its looks; pressing one gives the page that look. */
export function LookTiles<K extends string>({ editor, looks, chosen, settled, name, onChoose }: LookTilesProps<K>) {
  const pictures = useSmallPages(editor, looks)
  const { width, height } = RATIO_SIZES[editor.resolved!.canvas]
  return (
    <KindTiles settled={settled}>
      {(Object.keys(looks) as K[]).map((look) => (
        <KindTile
          key={look}
          settled={settled}
          aspectRatio={width / height}
          media={
            <span className="library-look">
              {effectsSupported() ? <Skeleton /> : <span />}
              <canvas className="library-paper" ref={(node) => void (pictures.current[look] = node)} aria-hidden />
            </span>
          }
          label={name(look)}
          pressed={look === chosen}
          onPressedChange={() => onChoose(look)}
        />
      ))}
    </KindTiles>
  )
}

/** Another sheet of the same: the next seed. */
export function Another({ label, seed, range, onChange }: { label: string; seed: number; range: { max: number }; onChange: (seed: number) => void }) {
  return (
    <Button variant="secondary" size="sm" onClick={() => onChange((seed % range.max) + 1)}>
      <Dices aria-hidden />
      {label}
    </Button>
  )
}

/** Says that a layer in use is left out of the SVG, or that this browser cannot draw it. */
export function PixelNote({ on, text }: { on: boolean; text: MessageKey }) {
  const { t } = useI18n()
  const supported = effectsSupported()
  const layer = use(KindLayerContext)
  if (supported && (!on || layer?.at === 'kinds')) return null
  return (
    <p className="layout-generate__note" data-problem={!supported || undefined}>
      {t(supported ? text : 'page.paper.unsupported')}
    </p>
  )
}
