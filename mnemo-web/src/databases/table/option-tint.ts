import { tableTints } from "@/notes/editor/table/tints"

import type { Property, SelectOption } from "../model/schema"

/** Option colours are the table block's tint ids. Grey, none and an id this build does not know draw neutral. */
export function hueOf(color: string | undefined): number | null {
  const hue = tableTints.find((tint) => tint.id === color)?.hue
  return hue === undefined || hue === "" || Number.isNaN(Number(hue)) ? null : Number(hue)
}

export function optionOf(property: Property, optionId: string): SelectOption | undefined {
  for (const element of property.config?.options ?? []) {
    if (element.kind === "item" && element.item.id === optionId) return element.item
  }
  return undefined
}
