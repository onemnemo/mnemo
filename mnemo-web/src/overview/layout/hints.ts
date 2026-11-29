import type { WidgetPlacement } from "./engine"

export interface HintCell {
  column: number
  row: number
}

// Adjacent cells are not merged because each hint is a 1x1 square.
export function freeCells(placements: readonly WidgetPlacement[], columnCount: number): HintCell[] {
  const usedRows = Math.max(0, ...placements.map((p) => p.row + p.rowSpan))
  // The growth row is why an empty board still shows a full row of hints.
  const hintRows = usedRows + 1

  const occupied = Array.from({ length: hintRows }, () => new Array<boolean>(columnCount).fill(false))
  for (const p of placements) {
    // Clipped on both axes because this layer does not check placements.
    for (let r = p.row; r < Math.min(p.row + p.rowSpan, hintRows); r++) {
      for (let c = p.column; c < Math.min(p.column + p.columnSpan, columnCount); c++) occupied[r][c] = true
    }
  }

  const cells: HintCell[] = []
  for (let r = 0; r < hintRows; r++) {
    for (let c = 0; c < columnCount; c++) {
      if (!occupied[r][c]) cells.push({ column: c, row: r })
    }
  }

  return cells
}
