/** How a footer calculation is written. Pure: the locale is an input. */

import type { Property } from "../model/schema"
import { decimalsOf, formatNumberCell } from "./format"

const NUMBER_CALCS = new Set(["sum", "average", "median", "min", "max", "range"])

/** Binary arithmetic leaves a calculated number a tail of digits. Min, max and whole numbers come out as they are. */
function roundResult(calcId: string, value: number): number {
  if (calcId === "min" || calcId === "max" || Number.isInteger(value)) return value
  const size = Math.abs(value)
  // An average seldom comes out short: two decimals, or three digits for one below 1.
  if (calcId === "average") return size < 1 ? Number(value.toPrecision(3)) : (Math.sign(value) * Math.round(size * 100)) / 100
  // Twelve significant digits, and more for a long number so that three of them stay after the point.
  const whole = Math.max(0, Math.floor(Math.log10(size)) + 1)
  return Number(value.toPrecision(Math.min(15, Math.max(12, whole + 3))))
}

/** Percentages come from the engine as 0 to 1; counts are whole numbers; number calculations follow the property's format. */
export function formatCalcValue(calcId: string, value: number, property: Property, locale: string): string {
  if (calcId.startsWith("percent_")) return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value)
  if (property.type === "number" && NUMBER_CALCS.has(calcId)) {
    // Set decimals round on their own, from the unrounded value.
    const shown = decimalsOf(property.config) === undefined ? roundResult(calcId, value) : value
    return formatNumberCell(shown, property.config, locale)
  }
  return new Intl.NumberFormat(locale).format(value)
}

/** What a footer shows for the engine's answer: a sum over nothing is 0, the rest stay empty when there is no value. */
export function shownCalcValue(calcId: string, value: number | null): number | null {
  return value === null && calcId === "sum" ? 0 : value
}
