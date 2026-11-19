/** Notes as cards, five across, when the tile is one row tall and four wide. */
export const RECENT_NOTES_CARDS = 5

export function recentNotesFrameless(size: { rows: number }, renderColumns: number): boolean {
  return size.rows < 2 && renderColumns >= 4
}
