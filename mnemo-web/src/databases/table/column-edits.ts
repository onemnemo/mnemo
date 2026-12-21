/** Pure helpers for the column edits a table header offers: orders, drag targets, labels. */

import type { TranslateFn } from "@/i18n/types"

import { PROPERTY_TYPE_NAMES, specOf } from "../model/registry"
import { visiblePropertiesOf, liveProperties, type DatabaseSchema, type Property, type View, type ViewSort } from "../model/schema"
import { MIN_WIDTH } from "./column-width"

/** The width of the "+" cell at the end of the header strip. */
export const ADD_COLUMN_WIDTH = 36

/** The types a column can be added as or changed to: every type but the title. */
export const TYPE_CHOICES = PROPERTY_TYPE_NAMES.filter((type) => type !== "title")

/** Where a new property goes: after a column, or before the first one. */
export type InsertPlace = { readonly afterPropertyId: string } | { readonly atStart: true }

export function clampWidth(width: number): number {
  return Math.max(MIN_WIDTH, Math.round(width))
}

/** The ids the view shows, in order, from its list or from the schema when it has none. */
export function visibleIdsOf(view: View, schema: DatabaseSchema): string[] {
  return visiblePropertiesOf(view, schema).map((property) => property.id)
}

/** The live properties the view does not show, in schema order. */
export function hiddenPropertiesOf(view: View, schema: DatabaseSchema): Property[] {
  const shown = new Set(visibleIdsOf(view, schema))
  return liveProperties(schema).filter((property) => !shown.has(property.id))
}

/** The properties marked deleted, in schema order. */
export function deletedPropertiesOf(schema: DatabaseSchema): Property[] {
  const live = new Set(liveProperties(schema).map((property) => property.id))
  const seen = new Set<string>()
  const deleted: Property[] = []
  for (const element of schema.properties) {
    if (element.kind !== "item" || live.has(element.item.id) || seen.has(element.item.id)) continue
    seen.add(element.item.id)
    deleted.push(element.item)
  }
  return deleted
}

/** `ids` with `id` taken out and put back so it sits at index `to` of the result. */
export function moveId(ids: readonly string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id)
  const at = Math.max(0, Math.min(to, rest.length))
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

/**
 * The stored visible list with `id` put right after `afterId` (first when null), so ids the view holds
 * but does not show, deleted or unreadable ones, keep their place and survive.
 */
export function moveAfter(stored: readonly string[], id: string, afterId: string | null): string[] {
  const rest = stored.filter((other) => other !== id)
  const at = afterId === null ? -1 : rest.indexOf(afterId)
  return [...rest.slice(0, at + 1), id, ...rest.slice(at + 1)]
}

/**
 * The index a dragged column takes in the new order for a pointer at `x` (strip coordinates): the
 * number of other columns whose middle lies left of it. `floor` keeps it clear of a pinned column.
 */
export function reorderTarget(widths: readonly number[], from: number, x: number, floor: number): number {
  let left = 0
  let target = 0
  widths.forEach((width, index) => {
    if (index === from) return
    if (x > left + width / 2) target += 1
    left += width
  })
  return Math.max(floor, target)
}

/** The left edge, in strip coordinates, of the slot a dragged column would take at `target`. */
export function slotLeft(widths: readonly number[], from: number, target: number): number {
  let left = 0
  let seen = 0
  for (let index = 0; index < widths.length && seen < target; index++) {
    if (index === from) continue
    left += widths[index]
    seen += 1
  }
  return left
}

/** The name a column shows: its own, or the name of its type while it has none. */
export function propertyLabel(property: Property, t: TranslateFn): string {
  if ((property.name ?? "").trim() !== "") return property.name ?? ""
  const spec = specOf(property.type)
  return spec ? t("NotesEditor", spec.labelKey) : ""
}

const MAX_NAME = 200

/** The name of a copy: the original's with the first free number after it, as in "Budget (1)". */
export function copyName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.trim().toLocaleLowerCase()))
  const stem = name.trim().replace(/ \(\d{1,2}\)$/, "")
  for (let n = 1; ; n += 1) {
    const end = ` (${String(n)})`
    const copy = stem.slice(0, MAX_NAME - end.length) + end
    if (!used.has(copy.toLocaleLowerCase())) return copy
  }
}

/** The view's sort on a property, if it has one. */
export function sortOn(view: View, propertyId: string): ViewSort | undefined {
  for (const element of view.sorts ?? []) {
    if (element.kind === "item" && element.item.propertyId === propertyId) return element.item
  }
  return undefined
}

/** `count_not_empty` reads the key `DatabaseCalcCountNotEmpty`. */
export function calcLabelKey(calcId: string): string {
  return `DatabaseCalc${calcId
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")}`
}

/** The calculations the engine offers for a property's type. */
export function calculationsFor(property: Property): readonly string[] {
  return specOf(property.type)?.calculations ?? []
}

/** The first filter condition of the property's type, or null for a type this build does not know. */
export function firstCondition(property: Property): string | null {
  return specOf(property.type)?.conditions[0] ?? null
}
