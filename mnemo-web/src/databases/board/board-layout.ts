/** The columns of a board from the engine's groups. Pure. */

import type { Property } from "../model/schema"
import { isLiveOption } from "../table/option-list"
import type { ViewGroupResult } from "../view/engine"

/** How many cards a column shows before its Load more line, and how many more each press shows. */
export const COLUMN_PAGE = 50

export interface BoardColumn {
  readonly key: string
  readonly group: ViewGroupResult
  /** False for a deleted or unknown option: its cards stay visible, but nothing is dropped or added there. */
  readonly takesCards: boolean
}

/** Whether a card may be dropped into or added to this group. */
export function groupTakesCards(property: Property, groupKey: string): boolean {
  if (groupKey === "none") return true
  if (groupKey === "check:true" || groupKey === "check:false") return property.type === "check"
  return groupKey.startsWith("opt:") && isLiveOption(property, groupKey.slice(4))
}

/**
 * The columns in the engine's order. The "No value" column comes first and shows only when it holds cards
 * or the property is a Select, since a Status always starts with a value.
 */
export function boardColumns(groups: readonly ViewGroupResult[], property: Property, hidden: ReadonlySet<string> = new Set()): BoardColumn[] {
  return groups
    .filter((group) => group.key !== "all" && !hidden.has(group.key))
    .filter((group) => group.key !== "none" || group.rows.length > 0 || property.type === "select")
    .map((group) => ({ key: group.key, group, takesCards: groupTakesCards(property, group.key) }))
}
