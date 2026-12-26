import { useMemo, useState, type CSSProperties } from 'react'
import { useI18n } from '../i18n/context'

/** A short line that changes: the old one leaves upwards while the new one comes from below. */
export function Swap({ text }: { text: string }) {
  const [shown, setShown] = useState<{ text: string; was?: string }>({ text })
  if (shown.text !== text) setShown({ text, was: shown.text })
  return (
    <span className="swap">
      {shown.was ? (
        <span key={`${shown.was} leaves`} className="swap__was" aria-hidden onAnimationEnd={() => setShown({ text })}>
          {shown.was}
        </span>
      ) : null}
      <span key={text} className={shown.was ? 'swap__now swap__now--new' : 'swap__now'}>
        {text}
      </span>
    </span>
  )
}

/** An answer, coming in word by word in the same time whether it is short or long. */
export function Said({ text }: { text: string }) {
  const { locale } = useI18n()
  const words = useMemo(() => [...new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)].map(({ segment }) => segment), [text, locale])
  return (
    // eslint-disable-next-line atom63/no-inline-style -- how many words there are, as a custom property
    <p className="agent-answer__said" style={{ '--count': words.length } as CSSProperties}>
      {words.map((word, index) => (
        // eslint-disable-next-line atom63/no-inline-style -- which word it is, as a custom property
        <span key={index} className="agent-answer__word" style={{ '--index': index } as CSSProperties}>
          {word}
        </span>
      ))}
    </p>
  )
}
