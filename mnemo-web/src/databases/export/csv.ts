/**
 * A view as CSV text: RFC 4180, a comma between values, CRLF between rows, and a byte order mark so Excel reads it
 * as UTF-8. Pure.
 */

import type { ReadableRow } from "../model/registry"
import type { Property } from "../model/schema"
import { textForm } from "../model/text-form"

const BOM = "\uFEFF"

/** Quoted when it holds a separator, a quote or a line break, or starts or ends with a space a reader could trim. */
function field(value: string): string {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function formatCsv(rows: readonly (readonly string[])[]): string {
  return BOM + rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n"
}

/** The properties a view exports, in order: the title first, whether or not the view shows it, then the rest. */
export function exportedProperties(visible: readonly Property[], all: readonly Property[]): Property[] {
  const title = visible.find((property) => property.type === "title") ?? all.find((property) => property.type === "title")
  const rest = visible.filter((property) => property.type !== "title")
  return title ? [title, ...rest] : rest
}

/** The header and rows of a view. `name` gives the header of a property, so an unnamed one reads as it does in the table. */
export function viewTable(
  properties: readonly Property[],
  rows: readonly ReadableRow[],
  name: (property: Property) => string,
): string[][] {
  return [properties.map(name), ...rows.map((row) => properties.map((property) => textForm(row, property)))]
}
