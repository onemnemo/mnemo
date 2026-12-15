/** What a cell's text field shows when it opens and what its text writes. */

import type { DatabaseRow, WritableCell } from "../api"
import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { tidyNumber } from "./format"
import { parseNumberInput } from "./number-input"

export function initialText(row: DatabaseRow, property: Property, locale: string): string {
  const cell = read(row, property)
  if (cell === null) return ""
  if (cell.kind === "text") return cell.value
  if (cell.kind === "number") return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(tidyNumber(cell.value))
  return ""
}

/** Null clears the cell. Undefined means the text is not valid for the type. */
export function fieldCell(property: Property, text: string, locale: string): WritableCell | null | undefined {
  const type = property.type
  if (type === "number") {
    const parsed = parseNumberInput(text, locale)
    if (parsed.kind === "empty") return null
    return parsed.kind === "number" ? { kind: "number", value: parsed.value } : undefined
  }
  if (type !== "text" && type !== "url" && type !== "email" && type !== "phone") return undefined
  // Links are trimmed. Plain text keeps its spaces and line breaks.
  const value = type === "text" ? text : text.trim()
  return value.trim() === "" ? null : { kind: "text", tag: type, value }
}
