/** Options for the select, multi and status menus. */

import { STATUS_GROUP_NAMES } from "../model/registry"
import type { Property, SelectOption } from "../model/schema"

export type StatusGroup = (typeof STATUS_GROUP_NAMES)[number]

/** The menu draws at most this many rows. This keeps it fast with thousands of options. */
export const MAX_SHOWN = 100

/** New options use these colours in turn. Only Default is offered of Default and Grey because they look the same. */
export const OPTION_COLORS = ["red", "amber", "green", "teal", "blue", "violet", "pink"] as const

export const COLOR_CHOICES: readonly { id: string; labelKey: string }[] = [
  { id: "none", labelKey: "TableTintNone" },
  ...OPTION_COLORS.map((id) => ({ id, labelKey: `TableTint${id[0].toUpperCase()}${id.slice(1)}` })),
]

/** The checked colour. Grey and unknown ids show as Default. */
export function colorOf(option: SelectOption): string {
  return (OPTION_COLORS as readonly string[]).includes(option.color ?? "") ? (option.color as string) : "none"
}

/** Same rule as the host. The stored default is used unless it was deleted. Otherwise the first to-do option is used. */
export function statusDefaultId(property: Property): string | null {
  const live = liveOptions(property)
  const stored = property.config?.default
  if (stored !== undefined && live.some((option) => option.id === stored)) return stored
  return live.find((option) => option.group === "todo")?.id ?? null
}

/** Includes deleted options. */
export function allOptions(property: Property): SelectOption[] {
  return (property.config?.options ?? []).flatMap((element) => (element.kind === "item" ? [element.item] : []))
}

export function liveOptions(property: Property): SelectOption[] {
  return allOptions(property).filter((option) => option.deleted !== true)
}

/** Cells keep the id of a deleted option. */
export function isLiveOption(property: Property, optionId: string): boolean {
  return (property.config?.options ?? []).some((element) => element.kind === "item" && element.item.id === optionId && element.item.deleted !== true)
}

/** To-do if the stored group is missing or unknown. */
export function statusGroupOf(option: SelectOption): StatusGroup {
  return (STATUS_GROUP_NAMES as readonly string[]).includes(option.group ?? "") ? (option.group as StatusGroup) : "todo"
}

const fold = (text: string) => text.trim().toLocaleLowerCase()

/** `total` counts all matches, including those past `MAX_SHOWN`. */
export function matchOptions(property: Property, query: string): { shown: SelectOption[]; total: number } {
  const needle = fold(query)
  const matched = liveOptions(property).filter((option) => needle === "" || fold(option.name ?? "").includes(needle))
  if (property.type === "status") {
    const order = (option: SelectOption) => STATUS_GROUP_NAMES.indexOf(statusGroupOf(option))
    matched.sort((a, b) => order(a) - order(b))
  }
  return { shown: matched.slice(0, MAX_SHOWN), total: matched.length }
}

/** Null means no "Create" row. Status never has one because a new option needs a group. */
export function nameToCreate(property: Property, query: string): string | null {
  if (property.type === "status") return null
  const name = query.trim()
  if (name === "") return null
  return liveOptions(property).some((option) => fold(option.name ?? "") === fold(name)) ? null : name
}

export function nextColor(property: Property): string {
  return OPTION_COLORS[allOptions(property).length % OPTION_COLORS.length]
}

/** Two quick creates can both show up in one answer. The name picks the right one. */
export function addedOptionId(before: Property, after: Property | undefined, name: string): string | null {
  if (!after) return null
  const known = new Set(allOptions(before).map((option) => option.id))
  const added = allOptions(after).filter((option) => !known.has(option.id))
  return (added.find((option) => option.name === name) ?? added.at(-1))?.id ?? null
}

/**
 * Returns `afterOptionId` for the host. Undefined means the start. Null means the option cannot move. Deleted
 * options are skipped. For status, options in other groups are skipped too.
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
