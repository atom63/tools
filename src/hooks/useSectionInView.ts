import { useEffect, useState } from 'react'

/** Which of these sections (element ids, in page order) is at the top of what scrolls them; the last one once its end is reached. */
export function useSectionInView<Id extends string>(ids: readonly Id[]) {
  const [current, setCurrent] = useState<Id | undefined>(ids[0])
  const key = ids.join(' ')
  useEffect(() => {
    const sections = key.split(' ').flatMap((id) => document.getElementById(id) ?? [])
    const scroller = sections[0]?.closest('main') ?? undefined
    if (!scroller) return
    function look() {
      const { top, height } = scroller!.getBoundingClientRect()
      const ended = scroller!.scrollTop > 0 && scroller!.scrollTop + scroller!.clientHeight >= scroller!.scrollHeight - 1
      const passed = sections.filter((section) => section.getBoundingClientRect().top - top < height / 3)
      setCurrent((ended ? sections.at(-1) : (passed.at(-1) ?? sections[0]))?.id as Id)
    }
    look()
    scroller.addEventListener('scroll', look, { passive: true })
    return () => scroller.removeEventListener('scroll', look)
  }, [key])
  return current
}
