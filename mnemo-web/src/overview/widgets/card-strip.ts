/** Cards across a strip. */
export const STRIP_CARDS = 5

/** A strip draws its own cards, with nothing behind them, only when it spans all four columns in one row. */
export function stripFrameless(size: { rows: number }, renderColumns: number): boolean {
  return size.rows < 2 && renderColumns >= 4
}
