/** Where a range of cells is drawn and which cell a pointer is over. Pure: sizes and indexes in, rectangles out. */

import type { GridRange } from "./grid-keys"

export interface RangeRect {
  readonly top: number
  readonly height: number
  readonly left: number
  readonly width: number
}

/** The left edge of each column, and the end of the last. */
export function columnOffsets(widths: readonly number[]): number[] {
  const offsets = [0]
  for (const width of widths) offsets.push(offsets[offsets.length - 1] + width)
  return offsets
}

/**
 * One rectangle per run of consecutive entries that hold range rows. A group header, a "+ New" line or a
 * footer between two rows of the range splits it, so those are never covered.
 */
export function rangeRects(
  range: GridRange,
  rowIds: readonly string[],
  entryIndexOf: ReadonlyMap<string, number>,
  offsets: readonly number[],
  rowHeight: number,
): RangeRect[] {
  const left = offsets[range.columnFrom] ?? 0
  const width = (offsets[range.columnTo + 1] ?? left) - left
  const rects: RangeRect[] = []
  let runStart = -1
  let previous = -2
  const close = () => {
    if (runStart >= 0) rects.push({ top: runStart * rowHeight, height: (previous - runStart + 1) * rowHeight, left, width })
  }
  for (let row = range.rowFrom; row <= range.rowTo; row++) {
    const entry = entryIndexOf.get(rowIds[row])
    if (entry === undefined) continue
    if (entry !== previous + 1) {
      close()
      runStart = entry
    }
    previous = entry
  }
  close()
  return rects
}

/** The column under an x offset from the body's left edge, clamped to the columns. */
export function columnAtOffset(offsets: readonly number[], x: number): number {
  const last = offsets.length - 2
  if (last < 0) return -1
  for (let column = 0; column <= last; column++) if (x < offsets[column + 1]) return column
  return last
}
