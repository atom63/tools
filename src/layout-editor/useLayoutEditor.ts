import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { composePage, prepareText, sideOf, type Layer, type Notice } from '../page/render'
import { resolvePage } from '../page/resolve'
import type { AxisPage, ResolvedPage } from '../page/types'
import { restoreNamed, restoreUploads } from '../lib/keptUploads'
import { tools } from '../tools'
import { fetchToolAsset } from '../tools/assets'
import { getFace } from '../tools/layout/face'
import { backTo, commit, redo, settle, startHistory, undo, type History } from './document'
import { OUTSIDE, pageInside, stillInside, withInside, type Inside } from './sheets'
import { savePage, startPage } from './storage'
import { usePagePictures } from './usePagePictures'

function resolved(page: AxisPage): ResolvedPage | undefined {
  const result = resolvePage(page, tools)
  return 'elements' in result ? result : undefined
}

/** One side as the canvas shows it: the back has the sheet's paper and wear, and none of what lies over the page. */
const inView = (page: ResolvedPage | undefined, { side }: Inside) => page && (side === 'front' ? sideOf(page, side) : { ...sideOf(page, side), effects: {}, film: undefined })

/** The faces and characters a page's text needs: what `prepareText` has to have loaded. */
function typeKey(page: ResolvedPage) {
  return JSON.stringify(page.elements.flatMap((element) => (element.kind === 'text' ? [[element.text.face, element.text.text]] : [])))
}

export type PageChange = { page: AxisPage } | { photos: (page: AxisPage) => AxisPage }

/** Where a page that is no page of this browser comes from and goes to: a file of the local workspace. */
export interface PageSource {
  name: string
  /** The file, relative to the folder. */
  path: string
  page: AxisPage
  save: (page: AxisPage) => void
  /** Writes a change that still waits; done once the file has it. */
  settle: () => Promise<void>
  /** Hears of what changed there: the page is another one, or a photo in it is. Returns the unsubscribe. */
  listen: (onChange: (change: PageChange) => void) => () => void
  /** The page that `text` would be in the file's place; rejects where it is none. */
  read: (text: string) => Promise<AxisPage>
  /** Stores an export there and gives the path it got. */
  writeOut: (filename: string, bytes: Blob) => Promise<string | undefined>
}

/**
 * The layout editor's page: what is edited, its history, and how it looks now. `draft` is a page a drag shows
 * before it is let go, `look` one a choice under the pointer would give, and `guest` one that is shown for a while in
 * place of the page (what an agent has so far, or the page before it): on the canvas, not in the history.
 * The panels and the canvas see what the editor is `inside` of, one side of the page or of a sheet that lies on it,
 * as a page of its own; the history and the browser hold the whole page.
 * A page the browser does not keep yet is kept from its first edit; `onUnkept` hears of one it would not keep.
 * One with a `source` is saved there instead.
 */
export function useLayoutEditor(id: string, fresh: () => AxisPage | undefined, onUnkept: () => void, source?: PageSource) {
  const [start] = useState(() => source?.page ?? startPage(id, fresh()))
  const [history, setHistory] = useState<History>(() => startHistory(start))
  const [draft, setDraft] = useState<AxisPage>()
  const [look, setLook] = useState<AxisPage>()
  const [guest, setGuest] = useState<AxisPage>()
  const [uploadsReady, setUploadsReady] = useState(false)
  const [entered, setEntered] = useState<Inside>(OUTSIDE)
  const { page: saved } = history
  const root = draft ?? look ?? guest ?? saved
  const heldRoot = draft ?? saved
  // Left for good: a sheet laid down later may take the same name.
  if (entered.element !== undefined && stillInside(saved, entered) === OUTSIDE) setEntered(OUTSIDE)
  const { element, side } = stillInside(root, entered)
  const inside = useMemo((): Inside => ({ element, side }), [element, side])
  const page = useMemo(() => pageInside(root, inside), [root, inside])
  const held = useMemo(() => (heldRoot === root ? page : pageInside(heldRoot, inside)), [heldRoot, root, page, inside])
  /** Both sides of it. */
  const whole = useMemo(() => resolved(page), [page])
  const shown = useMemo(() => inView(whole, inside), [whole, inside])
  const heldShown = useMemo(() => (held === page ? shown : inView(resolved(held), inside)), [held, page, shown, inside])

  // Looking at a page changes nothing: it keeps its place among the others, and a new one leaves nothing behind.
  const written = useRef(start)
  const refused = useRef(onUnkept)
  useEffect(() => {
    refused.current = onUnkept
  })
  useEffect(() => {
    if (saved === written.current) return
    written.current = saved
    if (source) source.save(saved)
    else if (!savePage(id, saved)) refused.current()
  }, [id, saved, source])

  // A drag is one step back, however often the same thing is dragged, and so is a number that is typed and entered.
  // The second press of a double click belongs to the first.
  useEffect(() => {
    const onPress = (event: MouseEvent) => {
      if (event.detail < 2) setHistory(settle)
    }
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === 'Enter' || key === 'Tab') setHistory(settle)
    }
    window.addEventListener('mousedown', onPress, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onPress, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void restoreUploads()
      .then(() => restoreNamed(JSON.stringify(start)))
      .finally(() => {
        if (!cancelled) setUploadsReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [start])

  const { pictures, errors, lost, settled } = usePagePictures(whole, uploadsReady)

  // Text shows once its faces are in; `typed` changes when more of them arrive, so the page is set again.
  const [typed, setTyped] = useState('')
  const [untyped, setUntyped] = useState('')
  const needs = whole ? typeKey(whole) : ''
  useEffect(() => {
    if (!whole) return
    let cancelled = false
    prepareText(whole, fetchToolAsset).then(
      () => {
        if (!cancelled) setTyped(needs)
      },
      () => {
        if (!cancelled) setUntyped(needs)
      },
    )
    return () => {
      cancelled = true
    }
    // Only the faces and the words matter here, and `needs` holds both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needs])

  const composed = useMemo((): { layers: Layer[]; notices: Notice[] } => {
    if (!shown) return { layers: [], notices: [] }
    const elements = shown.elements.filter((element) => element.kind !== 'text' || getFace(element.text.face))
    return composePage({ ...shown, elements }, pictures)
    // `typed` stands for the faces, which live outside React.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, pictures, typed])

  /** The whole page after a change to what is in view. */
  const changed = useCallback(
    (from: AxisPage, change: (page: AxisPage) => AxisPage) => {
      const before = pageInside(from, inside)
      return withInside(from, inside, before, change(before))
    },
    [inside],
  )
  const edit = useCallback(
    (change: (page: AxisPage) => AxisPage, touched?: string) => {
      setLook(undefined)
      setGuest(undefined)
      setHistory((current) => commit(current, changed(current.page, change), touched))
    },
    [changed],
  )

  // Counts the changes no hand here made: a drag begun before one is let go of.
  const [outside, setOutside] = useState(0)
  /** Opens another page: the one it replaces is one undo away. */
  const open = useCallback((next: AxisPage) => {
    setEntered(OUTSIDE)
    setDraft(undefined)
    setGuest(undefined)
    setOutside((count) => count + 1)
    setHistory((current) => commit(current, next))
  }, [])
  useEffect(
    () =>
      source?.listen((change) => {
        if ('page' in change) return open(change.page)
        setDraft(undefined)
        setOutside((count) => count + 1)
        setHistory((current) => commit(current, change.photos(current.page)))
      }),
    [source, open],
  )

  return {
    id,
    /** The browser keeps it among its pages; a file of the workspace it does not. */
    kept: !source,
    outside,
    page,
    resolved: shown,
    /** What the canvas shows one side of, with both. */
    whole,
    /** The whole page, wherever the editor is in it. */
    root: heldRoot,
    inside,
    /** Goes to a side of the page, or of a sheet on it. */
    enter: useCallback((next: Inside) => {
      setLook(undefined)
      setEntered(next)
    }, []),
    /** The page as the panels describe it: what a hand drags, but not what it only points at. */
    held: useMemo(() => ({ page: held, resolved: heldShown }), [held, heldShown]),
    pictures,
    errors,
    lost,
    ...composed,
    /** Everything the page asks for is on the canvas: an export would match it. */
    settled: settled && typed === needs,
    /** Something the page asks for is still on its way, not refused. */
    loading: !(settled || Object.keys(errors).length > 0) || (typed !== needs && untyped !== needs),
    edit,
    /** A drag is under way. */
    dragging: draft !== undefined,
    /** A choice the pointer is on shows, which is not made. */
    previewing: draft === undefined && look !== undefined,
    /** Shows a page without keeping it; `undefined` goes back to the kept one. */
    setDraft: useCallback((next?: AxisPage) => setDraft(next && changed(saved, () => next)), [changed, saved]),
    /** Shows what an edit would give, until the next call or edit; `undefined` ends it. */
    preview: useCallback((change?: (page: AxisPage) => AxisPage) => setLook(change && changed(saved, change)), [changed, saved]),
    /** Shows another page in this one's place, which stays what is edited and kept; `undefined` ends it. */
    setGuest,
    open,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo: useCallback(() => {
      setGuest(undefined)
      setHistory(undo)
    }, []),
    redo: useCallback(() => {
      setGuest(undefined)
      setHistory(redo)
    }, []),
    /** Gives up all that was done since the whole page was `before`. */
    backTo: useCallback((before: AxisPage) => {
      setLook(undefined)
      setGuest(undefined)
      setHistory((current) => backTo(current, before))
    }, []),
  }
}

export type LayoutEditor = ReturnType<typeof useLayoutEditor>
