import { Button, MediaTile } from '@atom63/ui-react'
import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import { parsePath, pathBounds } from '../shape/path'
import { carryItem, type LibraryItem } from './libraryItem'
import { FIRST } from './libraryTabs'
import { SHAPE_STYLES, type ShapeId } from './shapeStyles'

/** Flat shapes to stand behind the type, and behind "All" a way to bring in a drawing. */
export function ShapesSection({ shapes, all, onAdd, onDrawing }: { shapes: ShapeId[]; all: boolean; onAdd: (item: LibraryItem) => void; onDrawing: (svg: string) => boolean }) {
  const compact = useCompact()
  const { t } = useI18n()
  const picker = useRef<HTMLInputElement>(null)
  const [opened, setOpened] = useState(false)
  const [refused, setRefused] = useState<string>()
  const open = all || opened
  const name = t('page.library.shapes')
  return (
    <section className="library-section" aria-label={name}>
      <div className="library-section__header">
        <h2>{name}</h2>
        {all ? null : (
          <Button variant="ghost" tone="muted" size={compact ? 'sm' : 'xs'} edge="end" aria-expanded={open} aria-label={`${name}: ${t(open ? 'page.library.less' : 'page.library.all')}`} onClick={() => setOpened(!opened)}>
            {t(open ? 'page.library.less' : 'page.library.all')}
          </Button>
        )}
      </div>
      <div className="library-grid">
        {(open ? shapes : shapes.slice(0, FIRST)).map((shape) => (
          <MediaTile
            key={shape}
            size="sm"
            media={<ShapePicture of={shape} />}
            label={t(`page.shape.${shape}`)}
            onActivate={() => onAdd({ kind: 'shape', shape })}
            draggable
            onDragStart={(event) => carryItem(event.dataTransfer, { kind: 'shape', shape })}
          />
        ))}
      </div>
      {opened && !all ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => picker.current?.click()}>
            <Upload aria-hidden />
            {t('page.shape.upload')}
          </Button>
          {/* eslint-disable-next-line atom63/no-raw-control -- the browser's file picker; the button above opens it */}
          <input
            ref={picker}
            type="file"
            hidden
            accept="image/svg+xml,.svg"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void file.text().then((svg) => setRefused(onDrawing(svg) ? undefined : file.name))
            }}
          />
          {refused ? (
            <p className="library-none" role="alert">
              {t('page.shape.refused', { name: refused })}
            </p>
          ) : (
            <p className="library-note">{t('page.shape.uploadHint')}</p>
          )}
        </>
      ) : null}
    </section>
  )
}

/** A shape in the interface's text colour. */
function ShapePicture({ of: id }: { of: ShapeId }) {
  const { shape } = SHAPE_STYLES[id]
  const { x, y, w, h } = pathBounds(shape.map(({ d }) => parsePath(d)!))
  return (
    <span className="library-shape">
      <svg viewBox={`${x} ${y} ${w} ${h}`} aria-hidden>
        {shape.map(({ d, stroke, width, round, evenodd }) => (
          <path key={d} d={d} fill={stroke ? 'none' : 'currentColor'} stroke={stroke ? 'currentColor' : undefined} strokeWidth={width} strokeLinecap={round ? 'round' : undefined} fillRule={evenodd ? 'evenodd' : undefined} />
        ))}
      </svg>
    </span>
  )
}
