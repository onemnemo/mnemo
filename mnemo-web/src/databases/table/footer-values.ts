/** How a footer calculation is written. Pure: the locale is an input. */

import type { Property } from "../model/schema"
import { formatNumberCell } from "./format"

const NUMBER_CALCS = new Set(["sum", "average", "median", "min", "max", "range"])

/** Percentages from the engine are 0 to 1. */
export function formatCalcValue(calcId: string, value: number, property: Property, locale: string): string {
  if (calcId.startsWith("percent_")) return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value)
  if (property.type === "number" && NUMBER_CALCS.has(calcId)) return formatNumberCell(value, property.config, locale)
  return new Intl.NumberFormat(locale).format(value)
}

/** An empty sum shows 0. Other calculations stay empty when there is no value. */
export function shownCalcValue(calcId: string, value: number | null): number | null {
  return value === null && calcId === "sum" ? 0 : value
}
