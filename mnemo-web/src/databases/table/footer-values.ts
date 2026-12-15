/** How a footer calculation is written. Pure: the locale is an input. */

import type { Property } from "../model/schema"
import { decimalsOf, formatNumberCell } from "./format"

const NUMBER_CALCS = new Set(["sum", "average", "median", "min", "max", "range"])

/** Rounds off floating point noise. Min, max and whole numbers are returned unchanged. */
function roundResult(calcId: string, value: number): number {
  if (calcId === "min" || calcId === "max" || Number.isInteger(value)) return value
  const size = Math.abs(value)
  // Averages rarely come out short. Round to two decimals, or three significant digits below 1.
  if (calcId === "average") return size < 1 ? Number(value.toPrecision(3)) : (Math.sign(value) * Math.round(size * 100)) / 100
  // Use 12 significant digits. Long numbers get up to 15 to keep three digits after the point.
  const whole = Math.max(0, Math.floor(Math.log10(size)) + 1)
  return Number(value.toPrecision(Math.min(15, Math.max(12, whole + 3))))
}

/** Percentages from the engine are 0 to 1. */
export function formatCalcValue(calcId: string, value: number, property: Property, locale: string): string {
  if (calcId.startsWith("percent_")) return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value)
  if (property.type === "number" && NUMBER_CALCS.has(calcId)) {
    // If decimals are set, format from the unrounded value.
    const shown = decimalsOf(property.config) === undefined ? roundResult(calcId, value) : value
    return formatNumberCell(shown, property.config, locale)
  }
  return new Intl.NumberFormat(locale).format(value)
}

/** An empty sum shows 0. Other calculations stay empty when there is no value. */
export function shownCalcValue(calcId: string, value: number | null): number | null {
  return value === null && calcId === "sum" ? 0 : value
}
