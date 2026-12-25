/** Which values a card or list row shows and can edit. */

import type { DatabaseRow } from "../api"
import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { editKindOf } from "../table/cell-keys"
import { isEmptyFor } from "../view/values"

/** An unchecked box counts as empty. */
export function hasValue(row: DatabaseRow, property: Property): boolean {
  if (specOf(property.type) === null) return row.values[property.id] !== undefined
  return !isEmptyFor(row, property)
}

/** Properties that can be edited from a row's menu. */
export function editableProperties(properties: readonly Property[]): Property[] {
  return properties.filter((property) => property.type !== "title" && editKindOf(property) !== "none")
}

const PLAIN_TYPES: ReadonlySet<string> = new Set(["number", "date", "created", "edited"])

/** Plain values are drawn in the secondary ink. */
export const isPlainValue = (property: Property): boolean => PLAIN_TYPES.has(property.type ?? "")
