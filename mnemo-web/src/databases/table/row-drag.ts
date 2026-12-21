/**
 * Where a dragged row lands, as pure functions. The list is the table's entries in order, one row
 * height each; a slot is an insertion point between two entries, 0 for above the first.
 */

import type { WritableCell } from "../api"
import type { Property } from "../model/schema"
import { cellFromGroup } from "../view/newRow"

export type DragItem =
  | { readonly kind: "group"; readonly key: string }
  | { readonly kind: "row"; readonly id: string; readonly groupKey: string }
  /** A new-row line or a footer: a boundary under the rows of a group, never a place to drop. */
  | { readonly kind: "edge" }

export interface DropPlace {
  /** Where the drop line is drawn: above the entry at this index. */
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
  /** Whether a row may leave its group: the group property is one a drop can set. */
  readonly crossGroups: boolean
}

/** The slot nearest to an offset from the top of the list. */
export function slotAt(offset: number, count: number, rowHeight: number): number {
  return Math.min(Math.max(Math.round(offset / rowHeight), 0), count)
}

/**
 * The place a drop at this slot gives the row, or null when it is not a place: the row's own spot, a
 * collapsed group, or another group when rows may not leave theirs. The neighbours are the nearest
 * rows of the same group, the dragged row left out.
 */
export function dropPlace(
  items: readonly DragItem[],
  slot: number,
  dragId: string,
  options: DropOptions,
  /** The group the drag started in, for a row that shows in several. */
  sourceGroupKey?: string,
): DropPlace | null {
  const from = items.findIndex((item) => item.kind === "row" && item.id === dragId && (sourceGroupKey === undefined || item.groupKey === sourceGroupKey))
  const dragged = items[from]
  if (!dragged || dragged.kind !== "row") return null

  let at = Math.min(Math.max(slot, 0), items.length)
  // A line under a new-row line or footer means the end of the group above.
  while (at > 0 && items[at - 1].kind === "edge") at -= 1
  // Above the first group header there is no group to drop into.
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

/** How far outside the rows or the board a drop still counts, so a release just past an edge is not lost. */
const DROP_REACH = 48

/** Whether a pointer is close enough to the part of a drop area that shows, which is what its scrollers leave of it. */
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

/** How fast to scroll while a drag is near an edge of the scroller: px per frame, negative for up. */
export function autoScrollDelta(pointer: number, top: number, bottom: number, edge = 56, step = 18): number {
  if (pointer < top + edge) return -Math.ceil((step * Math.min(top + edge - pointer, edge)) / edge)
  if (pointer > bottom - edge) return Math.ceil((step * Math.min(pointer - (bottom - edge), edge)) / edge)
  return 0
}

/** The cell change that puts a row in a group, or null when the group's property is not one a drop can set. */
export function groupCellChange(
  property: Property | undefined,
  groupKey: string,
): { set?: Record<string, WritableCell>; clear?: string[] } | null {
  if (!property || !groupAcceptsDrops(property)) return null
  if (groupKey === "none" && property.type !== "check") return { clear: [property.id] }
  // A deleted or unknown option keeps the rows it holds, but takes no new ones.
  const cell = cellFromGroup(property, groupKey)
  return cell && { set: { [property.id]: cell } }
}

/** Whether rows may be dropped into another group of this property. */
export function groupAcceptsDrops(property: Property | undefined): boolean {
  return property?.type === "check" || property?.type === "select" || property?.type === "status"
}
