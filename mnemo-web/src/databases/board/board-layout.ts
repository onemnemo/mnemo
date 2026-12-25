import type { Property } from "../model/schema"
import { isLiveOption } from "../table/option-list"
import type { ViewGroupResult } from "../view/engine"

/** Cards shown per column at first. Each Load more click adds this many. */
export const COLUMN_PAGE = 50

export interface BoardColumn {
  readonly key: string
  readonly group: ViewGroupResult
  /** False for a deleted or unknown option. Its cards stay visible but none can be added or dropped there. */
  readonly takesCards: boolean
}

export function groupTakesCards(property: Property, groupKey: string): boolean {
  if (groupKey === "none") return true
  if (groupKey === "check:true" || groupKey === "check:false") return property.type === "check"
  return groupKey.startsWith("opt:") && isLiveOption(property, groupKey.slice(4))
}

/**
 * Keeps the engine's order, where "No value" is first. An empty "No value" column only shows for a Select.
 * A Status always has a value.
 */
export function boardColumns(groups: readonly ViewGroupResult[], property: Property, hidden: ReadonlySet<string> = new Set()): BoardColumn[] {
  return groups
    .filter((group) => group.key !== "all" && !hidden.has(group.key))
    .filter((group) => group.key !== "none" || group.rows.length > 0 || property.type === "select")
    .map((group) => ({ key: group.key, group, takesCards: groupTakesCards(property, group.key) }))
}
