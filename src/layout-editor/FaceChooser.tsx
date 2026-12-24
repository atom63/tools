import { useEffect, type CSSProperties } from 'react'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { nameAsset, type FaceName } from '../tools/layout/face'
import { isCjk } from '../tools/layout/typeset'
import { Chooser } from './Chooser'
import { FAMILIES, faceIn, familyOf, type Family } from './families'

const loading = new Set<FaceName>()

/** Lets the interface write in one of the page's faces, once. */
function useFaceInList(face: FaceName) {
  useEffect(() => {
    if (loading.has(face)) return
    loading.add(face)
    const font = new FontFace(`page-${face}`, `url("${import.meta.env.BASE_URL}${nameAsset(face)}")`)
    document.fonts.add(font)
    font.load().catch(() => {
      document.fonts.delete(font)
      loading.delete(face)
    })
  }, [face])
}

/** A typeface's name, set in it. */
function FamilyLook({ family, name }: { family: Family; name: string }) {
  const face = faceIn(family, 'regular')
  useFaceInList(face)
  return (
    // eslint-disable-next-line atom63/no-inline-style -- the page's own face, as a custom property
    <span className="chooser__face" style={{ '--face': `"page-${face}"` } as CSSProperties}>
      {name}
    </span>
  )
}

interface FaceChooserProps {
  id: string
  value: FaceName
  /** The words it is for: a typeface without their characters can't be picked. */
  words: string
  onPreview: (face?: FaceName) => void
  onChange: (face: FaceName) => void
  boxed?: boolean
}

/** The typeface of a text. Its weight stays as near as the new typeface has one. */
export function FaceChooser({ id, value, words, onPreview, onChange, boxed }: FaceChooserProps) {
  const { t } = useI18n()
  const { family, weight } = familyOf(value)
  const nameOf = ({ id: item, name }: Family) => name ?? t(`page.family.${item}` as MessageKey)
  const chinese = Array.from(words).some(isCjk)
  const face = (item: string) => faceIn(FAMILIES.find(({ id: option }) => option === item)!, weight)
  return (
    <Chooser
      id={id}
      as="list"
      boxed={boxed}
      label={t('page.face')}
      value={family.id}
      named={nameOf(family)}
      options={FAMILIES.map((item) => ({ value: item.id, label: nameOf(item), look: <FamilyLook family={item} name={nameOf(item)} />, disabled: chinese && !item.han }))}
      onPreview={(item) => onPreview(item ? face(item) : undefined)}
      onChange={(item) => onChange(face(item))}
    >
      <span className="chooser__name">{nameOf(family)}</span>
    </Chooser>
  )
}
