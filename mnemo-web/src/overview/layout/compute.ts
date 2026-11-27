/** Grid placement for the board: which of the two placement algorithms a column count calls for. */

import { compact, pack, resolve, resolveOrder, type WidgetPlacement, type WidgetSize } from "./engine"
import { GAP, MAX_COLUMNS, ROW_HEIGHT } from "./metrics"

/** A grid cell. */
export interface Cell {
  column: number
  row: number
}

/**
 * The per-child layout input. Callers pass whole widget hosts, which carry an instance id and
 * settings too; only these three fields reach the engine.
 */
export interface ChildDesc {
  column: number
  row: number
  size: WidgetSize
}

/**
 * Grid coordinates for every child. Which cell a tile lands in depends on the column count alone,
 * so a renderer that sizes its columns in CSS needs no pixel width.
 */
export function computePlacements(
  children: readonly ChildDesc[],
  columnCount: number,
  anchorIndex: number,
): WidgetPlacement[] {
  return columnCount >= MAX_COLUMNS
    ? compact(
        resolve(
          children.map((c) => ({ column: c.column, row: c.row, size: c.size })),
          columnCount,
          anchorIndex,
        ),
        columnCount,
        anchorIndex,
      )
    : packInFlowOrder(children, columnCount)
}

/** The ids of a board in the order its tiles read on screen: top to bottom, then left to right. */
export function readingOrder(
  children: readonly (ChildDesc & { instanceId: string })[],
  placements: readonly WidgetPlacement[],
): string[] {
  return children
    .map((_, i) => i)
    .sort((a, b) => placements[a].row - placements[b].row || placements[a].column - placements[b].column || a - b)
    .map((i) => children[i].instanceId)
}

/** Placements aligned to `children` for the board packed densely in `order` at `columnCount`. */
export function placementsInOrder(
  children: readonly (ChildDesc & { instanceId: string })[],
  order: readonly string[],
  columnCount: number,
): WidgetPlacement[] {
  const indexOf = new Map(children.map((child, i) => [child.instanceId, i]))
  const packed = pack(
    order.map((id) => children[indexOf.get(id) ?? 0].size),
    Math.min(columnCount, MAX_COLUMNS),
  )
  const result = new Array<WidgetPlacement>(children.length)
  order.forEach((id, k) => {
    result[indexOf.get(id) ?? 0] = packed[k]
  })
  return result
}

/** The order a drop commits, and the cell each tile in it is stored at. */
interface SettledOrder {
  order: string[]
  cells: Cell[]
}

/** The reading order a release commits, with the dense four column cells that go with it. */
export function settleOrder(
  children: readonly (ChildDesc & { instanceId: string })[],
  order: readonly string[],
): SettledOrder {
  const placed = placementsInOrder(children, order, MAX_COLUMNS)
  const settled = readingOrder(children, placed)
  const indexOf = new Map(children.map((child, i) => [child.instanceId, i]))
  return { order: settled, cells: settled.map((id) => placed[indexOf.get(id) ?? 0]) }
}

/** Board height for a given row count, excluding the edit-mode growth row. */
export function extentHeightForRows(usedRows: number): number {
  return usedRows <= 0 ? 0 : usedRows * ROW_HEIGHT + (usedRows - 1) * GAP
}

/**
 * Below the widest breakpoint the stored coordinates no longer fit the grid, so they become flow
 * order input only and dense packing recomputes every position. Canonical order is the same
 * (row, column, index) ordering `resolve` processes in, which is why it is borrowed rather than
 * rewritten. The drag anchor is not used here.
 */
function packInFlowOrder(children: readonly ChildDesc[], columnCount: number): WidgetPlacement[] {
  const order = resolveOrder(children, -1)
  const packed = pack(
    order.map((i) => children[i].size),
    columnCount,
  )

  const placements = new Array<WidgetPlacement>(children.length)
  order.forEach((childIndex, k) => {
    placements[childIndex] = packed[k]
  })
  return placements
}
