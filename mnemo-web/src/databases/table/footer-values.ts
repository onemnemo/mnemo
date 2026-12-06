/** How a footer calculation is written. Pure: the locale is an input. */

import type { Property } from "../model/schema"
import { formatNumberCell } from "./format"

const NUMBER_CALCS = new Set(["sum", "average", "median", "min", "max", "range"])

/** Percentages come from the engine as 0 to 1; counts are whole numbers; number calculations follow the property's format. */
export function formatCalcValue(calcId: string, value: number, property: Property, locale: string): string {
  if (calcId.startsWith("percent_")) return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value)
  if (property.type === "number" && NUMBER_CALCS.has(calcId)) return formatNumberCell(value, property.config, locale)
  return new Intl.NumberFormat(locale).format(value)
}

/** What a footer shows for the engine's answer: a sum over nothing is 0, the rest stay empty when there is no value. */
export function shownCalcValue(calcId: string, value: number | null): number | null {
  return value === null && calcId === "sum" ? 0 : value
}
