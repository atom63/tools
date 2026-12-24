/** A number with as many places as its steps have. */
export const formatRange = (value: number, step: number) => value.toFixed(Number.isInteger(step) ? 0 : step < 0.01 ? 3 : 2)
