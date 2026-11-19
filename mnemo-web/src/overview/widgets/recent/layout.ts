/** One row of cards: three in two columns, five in four. A short wide tile has no room for a list. */
export function recentCardCount(renderColumns: number): number {
  return renderColumns >= 4 ? 5 : 3
}

/** The widget draws its own cards, with nothing behind them, whenever it is one row tall and wide. */
export function recentFrameless(size: { rows: number }, renderColumns: number): boolean {
  return size.rows < 2 && renderColumns >= 2
}
