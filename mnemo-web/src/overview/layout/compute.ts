import { compact, pack, resolve, resolveOrder, type WidgetPlacement, type WidgetSize } from "./engine"
import { GAP, MAX_COLUMNS, ROW_HEIGHT } from "./metrics"

export interface Cell {
  column: number
  row: number
}

export interface ChildDesc {
  column: number
  row: number
  size: WidgetSize
}

// Depends only on the column count. No pixel width is needed.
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

export function readingOrder(
  children: readonly (ChildDesc & { instanceId: string })[],
  placements: readonly WidgetPlacement[],
): string[] {
  return children
    .map((_, i) => i)
    .sort((a, b) => placements[a].row - placements[b].row || placements[a].column - placements[b].column || a - b)
    .map((i) => children[i].instanceId)
}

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

interface SettledOrder {
  order: string[]
  cells: Cell[]
}

export function settleOrder(
  children: readonly (ChildDesc & { instanceId: string })[],
  order: readonly string[],
): SettledOrder {
  const placed = placementsInOrder(children, order, MAX_COLUMNS)
  const settled = readingOrder(children, placed)
  const indexOf = new Map(children.map((child, i) => [child.instanceId, i]))
  return { order: settled, cells: settled.map((id) => placed[indexOf.get(id) ?? 0]) }
}

export function extentHeightForRows(usedRows: number): number {
  return usedRows <= 0 ? 0 : usedRows * ROW_HEIGHT + (usedRows - 1) * GAP
}

// Below the widest breakpoint stored coordinates only set the flow order.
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
