/** RFC 4180 CSV. It starts with a byte order mark so Excel reads it as UTF-8. */

import type { ReadableRow } from "../model/registry"
import type { Property } from "../model/schema"
import { textForm } from "../model/text-form"

const BOM = "\uFEFF"

/** Leading and trailing spaces are quoted too because a reader could trim them. */
function field(value: string): string {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function formatCsv(rows: readonly (readonly string[])[]): string {
  return BOM + rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n"
}

/** The title is always first, even if the view hides it. */
export function exportedProperties(visible: readonly Property[], all: readonly Property[]): Property[] {
  const title = visible.find((property) => property.type === "title") ?? all.find((property) => property.type === "title")
  const rest = visible.filter((property) => property.type !== "title")
  return title ? [title, ...rest] : rest
}

/** `name` returns the header text. Unnamed properties then match the table. */
export function viewTable(
  properties: readonly Property[],
  rows: readonly ReadableRow[],
  name: (property: Property) => string,
): string[][] {
  return [properties.map(name), ...rows.map((row) => properties.map((property) => textForm(row, property)))]
}
