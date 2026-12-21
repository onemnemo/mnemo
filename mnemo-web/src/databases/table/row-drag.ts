/**
 * Drop positions for a dragged row. Every entry in the list is one row high. A slot is a gap between
 * entries. Slot 0 is above the first one.
 */

import type { WritableCell } from "../api"
import type { Property } from "../model/schema"
import { cellFromGroup } from "../view/newRow"

export type DragItem =
  | { readonly kind: "group"; readonly key: string }
  | { readonly kind: "row"; readonly id: string; readonly groupKey: string }
  /** A new-row line or a footer. Rows cannot be dropped on it. */
  | { readonly kind: "edge" }

export interface DropPlace {
  /** The drop line is drawn above the entry at this index. */
  readonly slot: number
  readonly groupKey: string
  readonly afterRowId?: string
  readonly beforeRowId?: string
}

export interface RowMove {
  readonly rowId: string
  readonly sourceGroupKey: string
  readonly place: DropPlace
}

export interface DropOptions {
  readonly collapsed: ReadonlySet<string>
  /** True if a drop can set the group property. */
  readonly crossGroups: boolean
}

export function slotAt(offset: number, count: number, rowHeight: number): number {
  return Math.min(Math.max(Math.round(offset / rowHeight), 0), count)
}

/**
 * Returns null for the row's current position, a collapsed group, or another group when `crossGroups`
 * is false. The before and after ids skip the dragged row.
 */
export function dropPlace(
  items: readonly DragItem[],
  slot: number,
  dragId: string,
  options: DropOptions,
  /** The group the drag started in. A row can be shown in several groups. */
  sourceGroupKey?: string,
): DropPlace | null {
  const from = items.findIndex((item) => item.kind === "row" && item.id === dragId && (sourceGroupKey === undefined || item.groupKey === sourceGroupKey))
  const dragged = items[from]
  if (!dragged || dragged.kind !== "row") return null

  let at = Math.min(Math.max(slot, 0), items.length)
  // A slot under a new-row line or footer means the end of the group above.
  while (at > 0 && items[at - 1].kind === "edge") at -= 1
  // There is no group above the first header. Use the first group.
  if (at === 0 && items[0]?.kind === "group") at = 1

  const previous = items[at - 1]
  const first = items[0]
  const groupKey = previous ? (previous.kind === "group" ? previous.key : previous.kind === "row" ? previous.groupKey : null) : first?.kind === "row" ? first.groupKey : null
  if (groupKey === null) return null
  if (options.collapsed.has(groupKey)) return null
  if (groupKey !== dragged.groupKey && !options.crossGroups) return null
  if (groupKey === dragged.groupKey && (at === from || at === from + 1)) return null

  let afterRowId: string | undefined
  for (let index = at - 1; index >= 0; index--) {
    const item = items[index]
    if (item.kind !== "row") break
    if (item.id === dragId) continue
    afterRowId = item.id
    break
  }
  let beforeRowId: string | undefined
  for (let index = at; index < items.length; index++) {
    const item = items[index]
    if (item.kind !== "row") break
    if (item.id === dragId) continue
    beforeRowId = item.id
    break
  }
  return { slot: at, groupKey, ...(afterRowId === undefined ? {} : { afterRowId }), ...(beforeRowId === undefined ? {} : { beforeRowId }) }
}

export interface DropBox {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

/** A drop this close outside the rows or the board still counts. */
const DROP_REACH = 48

/** Only the visible part of `area` counts. `clips` are the boxes of its scroll containers. */
export function overDropArea(x: number, y: number, area: DropBox, clips: readonly (DropBox | undefined)[]): boolean {
  let { left, right, top, bottom } = area
  for (const clip of clips) {
    if (!clip) continue
    left = Math.max(left, clip.left)
    right = Math.min(right, clip.right)
    top = Math.max(top, clip.top)
    bottom = Math.min(bottom, clip.bottom)
  }
  if (right < left || bottom < top) return false
  return x >= left - DROP_REACH && x <= right + DROP_REACH && y >= top - DROP_REACH && y <= bottom + DROP_REACH
}

/** Scroll speed in px per frame while dragging near an edge. Negative is up. */
export function autoScrollDelta(pointer: number, top: number, bottom: number, edge = 56, step = 18): number {
  if (pointer < top + edge) return -Math.ceil((step * Math.min(top + edge - pointer, edge)) / edge)
  if (pointer > bottom - edge) return Math.ceil((step * Math.min(pointer - (bottom - edge), edge)) / edge)
  return 0
}

/** Returns null if a drop cannot put a row in this group. */
export function groupCellChange(
  property: Property | undefined,
  groupKey: string,
): { set?: Record<string, WritableCell>; clear?: string[] } | null {
  if (!property || !groupAcceptsDrops(property)) return null
  if (groupKey === "none" && property.type !== "check") return { clear: [property.id] }
  // Rows cannot be dropped into the group of a deleted or unknown option.
  const cell = cellFromGroup(property, groupKey)
  return cell && { set: { [property.id]: cell } }
}

export function groupAcceptsDrops(property: Property | undefined): boolean {
  return property?.type === "check" || property?.type === "select" || property?.type === "status"
}
