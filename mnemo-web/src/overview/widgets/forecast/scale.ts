// The tallest bar may be this many times the next largest day before the scale stops following it.
const CAP_RATIO = 2

export function chartScale(totals: readonly number[]): number {
  const sorted = [...totals].sort((a, b) => b - a)
  const [top = 0, next = 0] = sorted
  if (next <= 0) return Math.max(1, top)
  return Math.max(1, Math.min(top, next * CAP_RATIO))
}

export function barFraction(total: number, scale: number): number {
  return Math.min(1, Math.max(0, total) / scale)
}
