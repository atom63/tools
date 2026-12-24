/**
 * What a number field is given, as a number: a value (`1.2`, `150%`, `-15°`), a sum (`260*1.5`, `(12+4)/2`), or one
 * that starts from the value there is (`+20`, `*2`, `/3`). A leading minus is a negative number. Undefined when it is
 * none of these.
 */
export function sum(typed: string, now: number): number | undefined {
  const given = typed.replace(/[\s°%]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/,/g, '.')
  const source = /^[+*/]/.test(given) ? `(${now})${given}` : given
  let at = 0
  function atom(): number {
    if (source[at] === '-') {
      at += 1
      return -atom()
    }
    if (source[at] === '(') {
      at += 1
      const inside = terms()
      if (source[at] !== ')') return NaN
      at += 1
      return inside
    }
    const digits = /^(\d+\.?\d*|\.\d+)/.exec(source.slice(at))?.[0]
    if (!digits) return NaN
    at += digits.length
    return Number(digits)
  }
  function factors() {
    let value = atom()
    while (source[at] === '*' || source[at] === '/') {
      const times = source[at] === '*'
      at += 1
      const next = atom()
      value = times ? value * next : value / next
    }
    return value
  }
  function terms(): number {
    let value = factors()
    while (source[at] === '+' || source[at] === '-') {
      const plus = source[at] === '+'
      at += 1
      const next = factors()
      value = plus ? value + next : value - next
    }
    return value
  }
  const value = terms()
  return at === source.length && Number.isFinite(value) ? value : undefined
}

/** `value` on a control's steps, counted from its least, and inside its ends. */
export function onStep(value: number, min: number, max: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(6))
}
