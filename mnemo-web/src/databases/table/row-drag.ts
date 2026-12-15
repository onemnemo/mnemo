/**
 * Drop positions for a dragged row. Every entry in the list is one row high. A slot is a gap between
 * entries. Slot 0 is above the first one.
 */

import type { WritableCell } from "../api"
import type { Property } from "../model/schema"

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
  if (!property) return null
  if (property.type === "check") {
    return groupKey === "check:true" || groupKey === "check:false" ? { set: { [property.id]: { kind: "check", value: groupKey === "check:true" } } } : null
  }
  if (property.type !== "select" && property.type !== "status") return null
  if (groupKey === "none") return { clear: [property.id] }
  if (!groupKey.startsWith("opt:")) return null
  const optionId = groupKey.slice(4)
  // A deleted or unknown option keeps the rows it holds, but takes no new ones.
  const live = (property.config?.options ?? []).some((element) => element.kind === "item" && element.item.id === optionId && element.item.deleted !== true)
  return live ? { set: { [property.id]: { kind: "option", tag: property.type, optionId } } } : null
}

export function groupAcceptsDrops(property: Property | undefined): boolean {
  return property?.type === "check" || property?.type === "select" || property?.type === "status"
}
