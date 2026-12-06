/** Pure helpers for the filter and sort bar: which value a condition takes, how a stored value reads, and the pill texts. */

import type { TranslateFn } from "@/i18n/types"

import { isValidDateValue, parseDateValue } from "../model/date"
import { specOf } from "../model/registry"
import { liveProperties, propertyById, type DatabaseSchema, type Property, type SchemaElement, type SelectOption, type ViewFilter, type ViewSort } from "../model/schema"
import { propertyLabel } from "./column-edits"

/** What a filter condition asks the viewer for. */
export type ValueKind = "none" | "text" | "number" | "options" | "day" | "range" | "check"

const NO_VALUE_CONDITIONS = ["is_empty", "is_not_empty"]

export function valueKindOf(property: Property, condition: string | undefined): ValueKind {
  if (condition === undefined || NO_VALUE_CONDITIONS.includes(condition)) return "none"
  switch (property.type) {
    case "number":
      return "number"
    case "select":
    case "status":
    case "multi":
      return "options"
    case "date":
    case "created":
    case "edited":
      return condition === "between" ? "range" : "day"
    case "check":
      return "check"
    default:
      return "text"
  }
}

/** `does_not_contain` reads the key `DatabaseConditionDoesNotContain`. */
export function conditionLabelKey(condition: string): string {
  return `DatabaseCondition${condition
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")}`
}

/** The condition and value a filter starts with: the type's first condition, and a value only where one is always right. */
export function newFilterOf(property: Property): { condition: string; value?: boolean } | null {
  const condition = specOf(property.type)?.conditions[0]
  if (condition === undefined) return null
  return valueKindOf(property, condition) === "check" ? { condition, value: true } : { condition }
}

/** The value to keep when the condition changes, or undefined to clear it because its shape no longer fits. */
export function carryValue(property: Property, from: string | undefined, to: string, value: unknown): unknown {
  return value !== undefined && valueKindOf(property, from) === valueKindOf(property, to) ? value : undefined
}

export const textValueOf = (value: unknown): string => (typeof value === "string" ? value : "")

export const numberTextOf = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? String(value) : "")

export function optionIdsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

export function daysOf(value: unknown): { start: string; end: string } {
  const parsed = parseDateValue(value)
  return { start: parsed?.start ?? "", end: parsed?.end ?? "" }
}

/** A comma followed by groups of three digits, as in 1,000 or 12,345,678. A leading zero group, as in 0,123, is a decimal. */
const GROUPED = /^[+-]?(?!0,)\d{1,3}(,\d{3})+$/

/**
 * The number a typed field holds, or null while it is empty or not a number. A single comma with no
 * dot is a decimal comma (`1,5`) unless the digits read as thousands (`1,000`); other commas group.
 */
export function parseNumberText(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === "") return null
  const commas = trimmed.split(",").length - 1
  const normal = commas === 1 && !trimmed.includes(".") && !GROUPED.test(trimmed) ? trimmed.replace(",", ".") : trimmed.replaceAll(",", "")
  const parsed = Number(normal)
  return Number.isFinite(parsed) ? parsed : null
}

/** The day `offset` days from `now` as YYYY-MM-DD in local time. */
export function dayOffsetText(offset: number, now: Date = new Date()): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
  const pad = (value: number, width: number) => String(value).padStart(width, "0")
  return `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1, 2)}-${pad(day.getDate(), 2)}`
}

/** A typed day, YYYY-MM-DD, or null when it is not a real date. */
export function parseDayText(text: string): string | null {
  const trimmed = text.trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) && isValidDateValue({ start: trimmed }) ? trimmed : null
}

/** The stored value for a pair of typed days, or null until the days make a valid range. */
export function rangeValueOf(startText: string, endText: string): { start: string; end: string } | null {
  const start = parseDayText(startText)
  const end = parseDayText(endText)
  return start !== null && end !== null && end >= start ? { start, end } : null
}

/** The property a pill is about, or undefined when it is gone, deleted or of a type this build does not know. */
export function usablePropertyOf(schema: DatabaseSchema, propertyId: string | undefined): Property | undefined {
  const property = propertyId === undefined ? undefined : propertyById(schema, propertyId)
  return property !== undefined && property.deleted !== true && specOf(property.type) !== null ? property : undefined
}

export function itemsOf<T extends { id: string }>(elements: readonly SchemaElement<T>[] | undefined): T[] {
  return (elements ?? []).flatMap((element) => (element.kind === "item" ? [element.item] : []))
}

export function liveOptionsOf(property: Property): SelectOption[] {
  return itemsOf(property.config?.options).filter((option) => option.deleted !== true)
}

/** The value part of a filter pill, such as `Reading, Done`; empty when the filter has no value yet. */
export function valueSummary(property: Property, filter: ViewFilter, t: TranslateFn): string {
  const kind = valueKindOf(property, filter.condition)
  switch (kind) {
    case "text":
      return textValueOf(filter.value)
    case "number":
      return numberTextOf(filter.value)
    case "options": {
      const wanted = new Set(optionIdsOf(filter.value))
      return liveOptionsOf(property)
        .filter((option) => wanted.has(option.id))
        .map((option) => ((option.name ?? "").trim() === "" ? t("NotesEditor", "DatabaseOptionUnnamed") : (option.name ?? "")))
        .join(", ")
    }
    case "day":
      return daysOf(filter.value).start
    case "range": {
      const { start, end } = daysOf(filter.value)
      return start !== "" && end !== "" ? t("NotesEditor", "DatabaseFilterRange", { start, end }) : ""
    }
    case "check":
      return typeof filter.value === "boolean" ? t("NotesEditor", filter.value ? "DatabaseChecked" : "DatabaseUnchecked") : ""
    case "none":
      return ""
  }
}

/** The pill text after the property name: the condition, then its value. */
export function filterSummary(property: Property, filter: ViewFilter, t: TranslateFn): string {
  const value = valueSummary(property, filter, t)
  const condition = filter.condition === undefined ? "" : t("NotesEditor", conditionLabelKey(filter.condition)).toLocaleLowerCase()
  return value === "" ? condition : `${condition} ${value}`.trim()
}

/** The names the sort pill lists: the sorts the engine applies, by property name. */
export function activeSortNames(schema: DatabaseSchema, sorts: readonly ViewSort[], inactive: ReadonlySet<string>, t: TranslateFn): string[] {
  return sorts.flatMap((sort) => {
    const property = inactive.has(sort.id) ? undefined : usablePropertyOf(schema, sort.propertyId)
    return property ? [propertyLabel(property, t)] : []
  })
}

/**
 * Where a dragged sort lands: the index it takes among the other sorts for a pointer at `y`, the count
 * of other rows whose middle lies above it. `middles` holds every row's middle in list order.
 */
export function sortDropIndex(middles: readonly number[], from: number, y: number): number {
  let index = 0
  middles.forEach((middle, at) => {
    if (at !== from && y > middle) index += 1
  })
  return index
}

/** The id the moved sort goes after in the new order, or null for the start. */
export function afterIdFor(ids: readonly string[], id: string, to: number): string | null {
  const rest = ids.filter((other) => other !== id)
  const at = Math.max(0, Math.min(to, rest.length))
  return at === 0 ? null : rest[at - 1]
}

/** The live properties of a type this build knows, for a filter, sort or group picker. */
export function pickableProperties(schema: DatabaseSchema, groupableOnly = false): Property[] {
  return liveProperties(schema).filter((property) => {
    const spec = specOf(property.type)
    return spec !== null && (!groupableOnly || spec.groupable)
  })
}
