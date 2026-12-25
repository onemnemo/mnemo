/** Copy and paste for table cells. */

import type { DatabaseRow, WritableCell } from "../api"
import { type BatchCell, MAX_OPTION_NAME, MAX_TEXT_CELL } from "../batch"
import { decodeCell, encodeCell } from "../model/cell"
import { read, readInstant } from "../model/registry"
import { isRecord, type Property } from "../model/schema"
import { initialText } from "./field-cell"
import { ordered, parseTypedDate, wallOf } from "./date-edit"
import { dateFormatOf, decimalsOf, formatDateCell, formatInstantCell, formatNumberCell, numberFormatOf, tidyNumber } from "./format"
import { parseNumberInput, parsePropertyNumber } from "./number-input"
import { liveOptions } from "./option-list"

// ---- Tab-separated text ------------------------------------------------------------------------------

const needsQuotes = (text: string) => /[\t\r\n"]/.test(text)

/** Writes the same format as Excel. */
export function formatTsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map((value) => (needsQuotes(value) ? `"${value.replace(/"/g, '""')}"` : value)).join("\t")).join("\r\n")
}

/** Reads the format Excel writes. Short rows are padded with empty values. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let value = ""
  let at = 0
  const end = text.length
  let pending = false
  while (at < end) {
    const char = text[at]
    if (char === '"' && value === "" && !pending) {
      pending = true
      at++
      while (at < end) {
        if (text[at] === '"') {
          if (text[at + 1] === '"') {
            value += '"'
            at += 2
            continue
          }
          at++
          break
        }
        value += text[at++]
      }
      continue
    }
    if (char === "\t") {
      row.push(value)
      value = ""
      pending = false
      at++
      continue
    }
    if (char === "\r" || char === "\n") {
      row.push(value)
      rows.push(row)
      row = []
      value = ""
      pending = false
      at += char === "\r" && text[at + 1] === "\n" ? 2 : 1
      continue
    }
    value += char
    pending = false
    at++
  }
  if (value !== "" || row.length > 0 || pending) {
    row.push(value)
    rows.push(row)
  }
  const width = rows.reduce((most, line) => Math.max(most, line.length), 0)
  return rows.map((line) => (line.length < width ? [...line, ...Array<string>(width - line.length).fill("")] : line))
}

const cellHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")

/** Keeps the stored values when cells are pasted back into Mnemo. */
export const CELLS_FORMAT = "application/x-mnemo-cells+json"

export interface CopiedCell {
  readonly text: string
  /** Null for an empty cell. Missing if only the text was copied. */
  readonly cell?: unknown
}

export interface CopiedBlock {
  readonly databaseId: string
  readonly columns: readonly { readonly propertyId: string; readonly type: string }[]
  readonly rows: readonly (readonly CopiedCell[])[]
}

export function writeClipboard(data: DataTransfer, block: CopiedBlock): void {
  const values = block.rows.map((row) => row.map((cell) => cell.text))
  data.setData(CELLS_FORMAT, JSON.stringify({ version: 1, ...block }))
  data.setData("text/plain", formatTsv(values))
  data.setData("text/html", `<table>${values.map((row) => `<tr>${row.map((value) => `<td>${cellHtml(value)}</td>`).join("")}</tr>`).join("")}</table>`)
}

/** Checks every field because any program can write this clipboard type. */
export function readCells(json: string): CopiedBlock | null {
  if (json === "") return null
  let found: unknown
  try {
    found = JSON.parse(json)
  } catch {
    return null
  }
  if (!isRecord(found) || found.version !== 1 || typeof found.databaseId !== "string") return null
  const { columns, rows } = found
  if (!Array.isArray(columns) || !Array.isArray(rows) || columns.length === 0 || rows.length === 0) return null
  if (!columns.every((column) => isRecord(column) && typeof column.propertyId === "string" && typeof column.type === "string")) return null
  if (!rows.every((row) => Array.isArray(row) && row.length === columns.length && row.every((cell) => isRecord(cell) && typeof cell.text === "string"))) return null
  return found as unknown as CopiedBlock
}

/** Whether the clipboard has more than one table cell. Plain text with tabs does not count. */
export function holdsBlock(data: Pick<DataTransfer, "getData">): boolean {
  if (!/<table[\s>]/i.test(data.getData("text/html"))) return false
  const rows = parseTsv(data.getData("text/plain"))
  return rows.length > 1 || (rows[0]?.length ?? 0) > 1
}

/** Types that can be copied between columns as stored. Option ids only work in their own column. */
const OPTION_FREE = new Set(["text", "url", "email", "phone", "number", "date", "check"])

function isValueOf(cell: WritableCell, property: Property): boolean {
  const isLive = (id: string) => liveOptions(property).some((option) => option.id === id)
  switch (cell.kind) {
    case "text":
      return cell.tag === property.type && cell.value.length <= MAX_TEXT_CELL
    case "option":
      return cell.tag === property.type && isLive(cell.optionId)
    case "multi":
      return property.type === "multi" && cell.optionIds.every(isLive)
    default:
      return cell.kind === property.type
  }
}

/** Null clears the cell. Undefined means the copied text must be parsed instead. */
export function storedCell(block: CopiedBlock, row: number, column: number, target: Property, databaseId: string): WritableCell | null | undefined {
  const from = block.columns[column]
  const copied = block.rows[row]?.[column]
  if (!from || !copied || copied.cell === undefined || from.type !== target.type) return undefined
  const sameProperty = block.databaseId === databaseId && from.propertyId === target.id
  if (!sameProperty && !OPTION_FREE.has(from.type)) return undefined
  if (copied.cell === null) return null
  const cell = decodeCell(copied.cell)
  if (cell.kind === "raw" || cell.kind === "ref" || !isValueOf(cell, target)) return undefined
  if (cell.kind !== "date") return cell
  // Drop unknown keys because any program can write to the clipboard.
  const { extra: _extra, ...value } = cell.value
  return { ...cell, value }
}

// ---- The text of a cell ------------------------------------------------------------------------------

export interface CheckWords {
  readonly yes: string
  readonly no: string
}

function numberText(row: DatabaseRow, property: Property, value: number, locale: string): string {
  const shown = formatNumberCell(value, property.config, locale)
  if (numberFormatOf(property.config) !== "plain" || decimalsOf(property.config) !== undefined) return shown
  // Plain numbers always use a decimal point. In some languages "1.125" would be read back as 1125.
  const back = parseNumberInput(shown, locale)
  return back.kind === "number" && back.value === tidyNumber(value) ? shown : initialText(row, property, locale)
}

export function cellText(row: DatabaseRow, property: Property, locale: string, words: CheckWords): string {
  const type = property.type
  if (type === "title") return row.title
  if (type === "created" || type === "edited") {
    const instant = readInstant(row, type)
    return instant === null ? "" : formatInstantCell(instant, locale, property.config?.hour12)
  }
  const cell = read(row, property)
  if (cell === null) return type === "check" ? words.no : ""
  switch (cell.kind) {
    case "text":
      return cell.value
    case "number":
      return numberText(row, property, cell.value, locale)
    case "option":
      return liveOptions(property).find((option) => option.id === cell.optionId)?.name ?? ""
    case "multi": {
      const names = new Map(liveOptions(property).map((option) => [option.id, option.name ?? ""]))
      return cell.optionIds.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])).join(", ")
    }
    case "date":
      return formatDateCell(cell.value, locale, property.config?.hour12, dateFormatOf(property.config))
    case "check":
      return cell.value ? words.yes : words.no
    default:
      return ""
  }
}

export function copiedCell(row: DatabaseRow, property: Property, locale: string, words: CheckWords): CopiedCell {
  const text = cellText(row, property, locale, words)
  const type = property.type
  if (type === "title" || !isWritableType(property)) return { text }
  const cell = read(row, property)
  if (cell === null) return { text, cell: null }
  return cell.kind === "raw" || cell.kind === "ref" ? { text } : { text, cell: encodeCell(cell) }
}

// ---- The cell a text makes ---------------------------------------------------------------------------

/** Other types are read-only, including types from a newer version. */
const WRITABLE = new Set(["title", "text", "url", "email", "phone", "number", "check", "select", "status", "multi", "date"])
export const isWritableType = (property: Property): boolean => property.type !== undefined && WRITABLE.has(property.type)

export type Parsed =
  | { readonly kind: "title"; readonly text: string }
  | { readonly kind: "cell"; readonly cell: BatchCell | null }
  /** The text does not fit the type. The cell is not changed. */
  | { readonly kind: "misfit" }
  | { readonly kind: "readonly" }

const TRUE = new Set(["true", "yes", "1", "x", "checked", "ja", "sí", "si", "はい", "✓", "✔"])
const FALSE = new Set(["false", "no", "0", "unchecked", "nei", "nein", "いいえ", ""])

/** Empty text clears the cell. */
export function parseForProperty(property: Property, raw: string, locale: string): Parsed {
  const type = property.type
  if (type === undefined || !WRITABLE.has(type)) return { kind: "readonly" }
  if (type === "title") return { kind: "title", text: raw.replace(/[\t\r\n]+/g, " ").trim() }
  const text = raw.trim()
  if (type === "text" || type === "url" || type === "email" || type === "phone") {
    const value = type === "text" ? raw : text
    if (value.trim() === "") return { kind: "cell", cell: null }
    return value.length > MAX_TEXT_CELL ? { kind: "misfit" } : { kind: "cell", cell: { kind: "text", tag: type, value } }
  }
  if (text === "") return { kind: "cell", cell: null }
  if (type === "number") {
    const parsed = parsePropertyNumber(text, property.config, locale)
    return parsed.kind === "number" ? { kind: "cell", cell: { kind: "number", value: parsed.value } } : { kind: "misfit" }
  }
  if (type === "check") {
    const word = text.toLocaleLowerCase()
    if (TRUE.has(word)) return { kind: "cell", cell: { kind: "check", value: true } }
    return FALSE.has(word) ? { kind: "cell", cell: { kind: "check", value: false } } : { kind: "misfit" }
  }
  if (type === "date") {
    const [from, to] = text.split(/\s*(?:→|->)\s*/)
    const start = parseTypedDate(from, locale)
    if (start === null) return { kind: "misfit" }
    const end = to === undefined ? null : parseTypedDate(to, locale)
    if (to !== undefined && end === null) return { kind: "misfit" }
    // The end only has a time if the start has one.
    const value = { start: wallOf(start.day, start.time) }
    return { kind: "cell", cell: { kind: "date", value: end === null ? value : ordered({ ...value, end: wallOf(end.day, start.time === null ? null : (end.time ?? start.time)) }) } }
  }
  const options = liveOptions(property)
  const find = (name: string) => options.find((option) => (option.name ?? "").trim().toLocaleLowerCase() === name.toLocaleLowerCase())
  if (type === "select" || type === "status") {
    if (text.length > MAX_OPTION_NAME) return { kind: "misfit" }
    const found = find(text)
    if (found) return { kind: "cell", cell: { kind: "option", tag: type, optionId: found.id } }
    if (type === "status") return { kind: "misfit" }
    return { kind: "cell", cell: { kind: "named", cell: { kind: "option", tag: "select", optionId: "" }, names: [text] } }
  }
  const names = text.split(",").map((name) => name.trim()).filter((name) => name !== "" && name.length <= MAX_OPTION_NAME)
  if (names.length === 0) return { kind: "misfit" }
  const ids: string[] = []
  const missing: string[] = []
  for (const name of names) {
    const found = find(name)
    if (found) ids.push(found.id)
    else missing.push(name)
  }
  if (missing.length === 0) return { kind: "cell", cell: { kind: "multi", optionIds: ids } }
  return { kind: "cell", cell: { kind: "named", cell: { kind: "multi", optionIds: ids }, names: missing } }
}
