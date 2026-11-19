/** Cards across the strip. */
export const RECENT_CARDS = 5

/** The widget draws its own cards, with nothing behind them, only when it spans all four columns in one row. */
export function recentFrameless(size: { rows: number }, renderColumns: number): boolean {
  return size.rows < 2 && renderColumns >= 4
}
