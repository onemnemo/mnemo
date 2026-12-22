/** Which values a card or a list row shows, and which it can edit. Pure. */

import type { DatabaseRow } from "../api"
import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { editKindOf } from "../table/cell-keys"
import { isEmptyFor } from "../view/values"

/** Whether the row holds something to show for the property. An unticked box counts as empty. */
export function hasValue(row: DatabaseRow, property: Property): boolean {
  if (specOf(property.type) === null) return row.values[property.id] !== undefined
  return !isEmptyFor(row, property)
}

/** The properties one row's values can be changed in from its menu: every live one with an editor. */
export function editableProperties(properties: readonly Property[]): Property[] {
  return properties.filter((property) => property.type !== "title" && editKindOf(property) !== "none")
}

const PLAIN_TYPES: ReadonlySet<string> = new Set(["number", "date", "created", "edited"])

/** Whether cards and list rows draw the value in the secondary ink, so it sits behind the title. */
export const isPlainValue = (property: Property): boolean => PLAIN_TYPES.has(property.type ?? "")
