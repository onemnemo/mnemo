/** The options a select, multi or status menu lists, and where its actions put them. Pure. */

import { STATUS_GROUP_NAMES } from "../model/registry"
import type { Property, SelectOption } from "../model/schema"

export type StatusGroup = (typeof STATUS_GROUP_NAMES)[number]

/** The most rows the menu draws, so a column with thousands of options opens at once. */
export const MAX_SHOWN = 100

/** New options take these in turn. Grey draws the same as Default, so the menu offers Default alone. */
export const OPTION_COLORS = ["red", "amber", "green", "teal", "blue", "violet", "pink"] as const

/** The colour rows of an option's menu, Default first. */
export const COLOR_CHOICES: readonly { id: string; labelKey: string }[] = [
  { id: "none", labelKey: "TableTintNone" },
  ...OPTION_COLORS.map((id) => ({ id, labelKey: `TableTint${id[0].toUpperCase()}${id.slice(1)}` })),
]

/** The colour row an option ticks. Grey and ids this build does not know draw as Default, so they tick it. */
export function colorOf(option: SelectOption): string {
  return (OPTION_COLORS as readonly string[]).includes(option.color ?? "") ? (option.color as string) : "none"
}

/** The option a new row of a status column starts with, by the host's rule: the stored default while it is live, else the first live to-do. */
export function statusDefaultId(property: Property): string | null {
  const live = liveOptions(property)
  const stored = property.config?.default
  if (stored !== undefined && live.some((option) => option.id === stored)) return stored
  return live.find((option) => option.group === "todo")?.id ?? null
}

/** Every decoded option, deleted ones included, in stored order. */
export function allOptions(property: Property): SelectOption[] {
  return (property.config?.options ?? []).flatMap((element) => (element.kind === "item" ? [element.item] : []))
}

export function liveOptions(property: Property): SelectOption[] {
  return allOptions(property).filter((option) => option.deleted !== true)
}

/** Whether the property has the option and it is not deleted. A cell keeps the id of an option that was deleted. */
export function isLiveOption(property: Property, optionId: string): boolean {
  return (property.config?.options ?? []).some((element) => element.kind === "item" && element.item.id === optionId && element.item.deleted !== true)
}

/** A status option's group, or to-do for one stored without a group this build knows. */
export function statusGroupOf(option: SelectOption): StatusGroup {
  return (STATUS_GROUP_NAMES as readonly string[]).includes(option.group ?? "") ? (option.group as StatusGroup) : "todo"
}

const fold = (text: string) => text.trim().toLocaleLowerCase()

/** The live options whose name holds the query, at most `MAX_SHOWN`, and how many matched in all. */
export function matchOptions(property: Property, query: string): { shown: SelectOption[]; total: number } {
  const needle = fold(query)
  const matched = liveOptions(property).filter((option) => needle === "" || fold(option.name ?? "").includes(needle))
  if (property.type === "status") {
    const order = (option: SelectOption) => STATUS_GROUP_NAMES.indexOf(statusGroupOf(option))
    matched.sort((a, b) => order(a) - order(b))
  }
  return { shown: matched.slice(0, MAX_SHOWN), total: matched.length }
}

/** The name a "Create" row would add, or null when the query is empty or names a live option. A status has no create, since a new option needs a group. */
export function nameToCreate(property: Property, query: string): string | null {
  if (property.type === "status") return null
  const name = query.trim()
  if (name === "") return null
  return liveOptions(property).some((option) => fold(option.name ?? "") === fold(name)) ? null : name
}

/** The colour the next new option takes. */
export function nextColor(property: Property): string {
  return OPTION_COLORS[allOptions(property).length % OPTION_COLORS.length]
}

/**
 * The id of the option the host added under `name`, found by comparing the options before and after.
 * A second create can answer with both new options, so the name picks between them.
 */
export function addedOptionId(before: Property, after: Property | undefined, name: string): string | null {
  if (!after) return null
  const known = new Set(allOptions(before).map((option) => option.id))
  const added = allOptions(after).filter((option) => !known.has(option.id))
  return (added.find((option) => option.name === name) ?? added.at(-1))?.id ?? null
}

/**
 * Where Move up or Move down puts an option: `afterOptionId` for the host, undefined for the start, or
 * null when it cannot move. It passes one live neighbour; deleted options and, for status, options of
 * other groups are stepped over.
 */
export function moveTarget(property: Property, optionId: string, direction: "up" | "down"): { afterOptionId: string | undefined } | null {
  const all = allOptions(property)
  const self = all.find((option) => option.id === optionId)
  if (!self) return null
  const group = property.type === "status" ? statusGroupOf(self) : null
  const siblings = all.filter((option) => option.deleted !== true && (group === null || statusGroupOf(option) === group))
  const at = siblings.findIndex((option) => option.id === optionId)
  if (direction === "down") {
    const next = siblings[at + 1]
    return next ? { afterOptionId: next.id } : null
  }
  const previous = siblings[at - 1]
  if (!previous) return null
  const rest = all.filter((option) => option.id !== optionId)
  const before = rest[rest.findIndex((option) => option.id === previous.id) - 1]
  return { afterOptionId: before?.id }
}
