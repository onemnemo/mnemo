/** The padding of the note column. It is px-14 or px-19 when a database fills the page. */
const COLUMN_PADDING = 56;
const FILLED_PADDING = 76;
/** Kept free at the pane's edge. */
const EDGE_MARGIN = 32;

/**
 * Clear space between the text column's right edge and the pane's right edge. The text is in the middle of the
 * pane, or at the left when a database fills the page.
 */
export function overhangOf(paneWidth: number, measure: number, filled: boolean): number {
  const padding = filled ? FILLED_PADDING : COLUMN_PADDING;
  const beside = Math.max(0, paneWidth - measure - padding * 2);
  return Math.max(0, Math.round((filled ? beside : beside / 2) + padding - EDGE_MARGIN));
}
