/**
 * The next item in a grid filled row by row. Up and Down go column by column so they reach every item.
 * A `current` of -1 starts at the first or last item.
 */
export function nextInColumns(current: number, step: 1 | -1, count: number, columns: number): number {
  const order: number[] = []
  for (let column = 0; column < columns; column++) for (let index = column; index < count; index += columns) order.push(index)
  const at = order.indexOf(current)
  if (at < 0) return order.at(step === 1 ? 0 : -1) ?? -1
  return order[(at + step + order.length) % order.length]
}
