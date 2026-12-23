/** The place each property has in every row of a list, so the values of a property line up. Pure. */

import type { DatabaseRow } from "../api"
import type { DateValue } from "../model/date"
import { read, readInstant } from "../model/registry"
import type { Property } from "../model/schema"
import { dateFormatOf, formatDateCell, formatInstantCell, formatNumberCell } from "../table/format"
import { linkText } from "../table/link-target"
import { liveOptions } from "../table/option-list"
import { hasValue } from "../layout/item-values"

export interface ListSlot {
  readonly property: Property
  readonly width: number
}

/** The space between two values in a list row. */
const GAP = 16
const TITLE_LEAST = 200
/** On a phone the title gives way, so the first property still shows. */
const NARROW = 480
const TITLE_LEAST_NARROW = 140

const PILL_FONT = 12
const VALUE_FONT = 13.5
const PILL_PADDING = 18
const GLYPH = 16
const PILL_GAP = 4

/** About how wide a text is, on the high side. CJK letters are as wide as they are tall. */
function textWidth(text: string, font: number): number {
  let ems = 0
  for (const letter of text) ems += letter.codePointAt(0)! >= 0x2e80 ? 1 : /[MWmw@%]/.test(letter) ? 0.9 : /\p{Lu}/u.test(letter) ? 0.72 : 0.57
  return ems * font
}

const between = (least: number, width: number, most: number) => Math.round(Math.min(most, Math.max(least, width)))

function optionWidth(property: Property): number {
  const names = liveOptions(property)
    .map((option) => textWidth(option.name ?? "", PILL_FONT) + PILL_PADDING + (property.type === "status" ? GLYPH : 0))
    .sort((a, b) => b - a)
  // A multi-select has room for its two longest names.
  return property.type === "multi" ? between(60, (names[0] ?? 0) + (names[1] ?? 0) + PILL_GAP, 200) : between(60, names[0] ?? 0, 180)
}

const MONTHS = Array.from({ length: 12 }, (_, month) => String(month + 1).padStart(2, "0"))
const widest = (texts: readonly string[]) => Math.max(...texts.map((text) => textWidth(text, VALUE_FONT)))

/** Wide enough for the longest month, with a year, a time or an end when a row has one. */
function dateWidth(property: Property, rows: readonly DatabaseRow[], locale: string, thisYear: number): number {
  let year = false
  let time = false
  let end = false
  for (const row of rows) {
    const cell = read(row, property)
    if (cell?.kind !== "date") continue
    for (const text of [cell.value.start, cell.value.end]) {
      if (text === undefined) continue
      year ||= Number(text.slice(0, 4)) !== thisYear
      time ||= text.length > 10
    }
    end ||= cell.value.end !== undefined
  }
  const sample = (month: string) => `${String(year ? thisYear + 1 : thisYear)}-${month}-28${time ? "T22:30" : ""}`
  const write = (value: DateValue) => formatDateCell(value, locale, property.config?.hour12, dateFormatOf(property.config), thisYear)
  return between(48, widest(MONTHS.map((month) => write({ start: sample(month), ...(end ? { end: sample(month) } : {}) }))), 260)
}

function instantWidth(property: Property, rows: readonly DatabaseRow[], locale: string, thisYear: number): number {
  const year = rows.some((row) => {
    const instant = readInstant(row, property.type)
    return instant !== null && new Date(instant).getFullYear() !== thisYear
  })
  const write = (month: string) => formatInstantCell(new Date(`${String(year ? thisYear + 1 : thisYear)}-${month}-28T22:30`).getTime(), locale, property.config?.hour12, thisYear)
  return between(48, widest(MONTHS.map(write)), 200)
}

/** Formats only the numbers that can be the widest: the largest, the smallest and the one with the most digits. */
function numberWidth(property: Property, rows: readonly DatabaseRow[], locale: string): number {
  let largest = 0
  let smallest = 0
  let longest = 0
  for (const row of rows) {
    const cell = read(row, property)
    if (cell?.kind !== "number") continue
    largest = Math.max(largest, cell.value)
    smallest = Math.min(smallest, cell.value)
    if (String(cell.value).length > String(longest).length) longest = cell.value
  }
  return between(48, widest([largest, smallest, longest].map((value) => formatNumberCell(value, property.config, locale))), 180)
}

/** The longest text of the property, measured. */
function textSlotWidth(property: Property, rows: readonly DatabaseRow[]): number {
  let longest = ""
  for (const row of rows) {
    const cell = read(row, property)
    const text = cell?.kind === "text" ? linkText(property.type, cell.value) : ""
    if (text.length > longest.length) longest = text
  }
  return between(48, textWidth(longest, VALUE_FONT), 240)
}

function slotWidth(property: Property, rows: readonly DatabaseRow[], locale: string, thisYear: number): number {
  switch (property.type) {
    case "status":
    case "select":
    case "multi":
      return optionWidth(property)
    case "date":
      return dateWidth(property, rows, locale, thisYear)
    case "created":
    case "edited":
      return instantWidth(property, rows, locale, thisYear)
    case "check":
      return 20
    case "number":
      return numberWidth(property, rows, locale)
    case "text":
    case "url":
    case "email":
    case "phone":
      return textSlotWidth(property, rows)
    default:
      return 160
  }
}

/** One place for each property, in view order. A property no row has a value for gets none. */
export function listSlots(properties: readonly Property[], rows: readonly DatabaseRow[], locale: string, thisYear: number): ListSlot[] {
  return properties
    .filter((property) => rows.some((row) => hasValue(row, property)))
    .map((property) => ({ property, width: slotWidth(property, rows, locale, thisYear) }))
}

/** How many slots a row of this width has room for beside its title. */
export function fittingSlots(slots: readonly ListSlot[], width: number): number {
  let room = width - (width < NARROW ? TITLE_LEAST_NARROW : TITLE_LEAST)
  const cut = slots.findIndex((slot) => {
    room -= slot.width + GAP
    return room < 0
  })
  return cut < 0 ? slots.length : cut
}

export function sameSlots(a: readonly ListSlot[], b: readonly ListSlot[]): boolean {
  return a.length === b.length && a.every((slot, index) => slot.property === b[index].property && slot.width === b[index].width)
}
