/** The columns of a board from the engine's groups, and the property a board groups by. Pure. */

import { liveProperties, type DatabaseSchema, type Property, type View } from "../model/schema"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"

const BOARD_GROUP_TYPES: ReadonlySet<string> = new Set(["status", "select", "check"])

/** Cards shown per column at first. Each Load more click adds this many. */
export const COLUMN_PAGE = 50

export interface BoardColumn {
  readonly key: string
  readonly group: ViewGroupResult
  /** False for a deleted or unknown option. Its cards stay visible but none can be added or dropped there. */
  readonly takesCards: boolean
}

export const canGroupBoard = (property: Property | undefined): boolean => property !== undefined && BOARD_GROUP_TYPES.has(property.type ?? "")

/** The property the board's columns come from, or undefined when the view's group cannot make columns. */
export function boardGroupProperty(view: View, schema: DatabaseSchema): Property | undefined {
  const property = groupPropertyOf(view, schema)
  return canGroupBoard(property) ? property : undefined
}

/** The property a view switched to Board groups by: the first Status, else Select, else Checkbox. */
export function boardFallbackGroup(schema: DatabaseSchema): Property | undefined {
  const live = liveProperties(schema)
  for (const type of ["status", "select", "check"]) {
    const found = live.find((property) => property.type === type)
    if (found) return found
  }
  return undefined
}

function liveOption(property: Property, optionId: string): boolean {
  return (property.config?.options ?? []).some((element) => element.kind === "item" && element.item.id === optionId && element.item.deleted !== true)
}

export function groupTakesCards(property: Property, groupKey: string): boolean {
  if (groupKey === "none") return true
  if (groupKey === "check:true" || groupKey === "check:false") return property.type === "check"
  return groupKey.startsWith("opt:") && liveOption(property, groupKey.slice(4))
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
