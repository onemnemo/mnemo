/** Reads a number typed into a cell in the app's locale. Pure: the locale is an input. */

import type { PropertyConfig } from "../model/schema"
import { currencyOf, numberFormatOf, numberFormatter, perLocale, tidyNumber, unitOf } from "./format"

export type ParsedNumber = { readonly kind: "empty" } | { readonly kind: "number"; readonly value: number } | { readonly kind: "invalid" }

/** `parseNumberInput` reads this back in the same locale. No digit grouping. */
export function editableNumber(value: number, locale: string): string {
  return numberFormatter(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(tidyNumber(value))
}

const marksOf = perLocale((locale) => {
  let decimal = "."
  let group = ","
  try {
    for (const part of new Intl.NumberFormat(locale).formatToParts(12345.6)) {
      if (part.type === "decimal") decimal = part.value
      else if (part.type === "group") group = part.value
    }
  } catch {
    // Unknown locales are read like English.
  }
  return { decimal, group }
})

// `\s` also matches the no-break spaces some locales use for grouping.
const SPACES = /\s/g
const MINUS = /−/g
// Full-width characters typed by Japanese and Chinese input methods.
const WIDE = /[０-９＋，－．％]/g
const PLAIN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

const escape = (mark: string) => mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Group marks must split groups of three digits and not follow a lone zero. "1,250" is 1250 and "0.250" is a decimal.
 * A single "," with no "." can also be a decimal comma. A trailing "%" is dropped.
 */
export function parseNumberInput(text: string, locale: string): ParsedNumber {
  let value = text
    .replace(WIDE, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .trim()
    .replace(MINUS, "-")
  if (value.endsWith("%")) value = value.slice(0, -1).trimEnd()
  if (value === "") return { kind: "empty" }
  const { decimal, group } = marksOf(locale)
  value = value.replace(SPACES, "")
  if (group.replace(SPACES, "") !== "" && value.includes(group)) {
    const grouped = new RegExp(`^[+-]?(?!0${escape(group)})\\d{1,3}(${escape(group)}\\d{3})+(${escape(decimal)}\\d*)?$`)
    if (grouped.test(value)) value = value.split(group).join("")
    else if (group === "," && value.split(",").length === 2 && !value.includes(".")) value = value.replace(",", ".")
    else if (group !== ".") return { kind: "invalid" }
  }
  if (decimal !== ".") {
    if (value.includes(decimal) && value.includes(".")) return { kind: "invalid" }
    value = value.replace(decimal, ".")
  }
  if (!PLAIN.test(value)) return { kind: "invalid" }
  const number = Number(value)
  if (!Number.isFinite(number)) return { kind: "invalid" }
  return { kind: "number", value: number === 0 ? 0 : number }
}

// Full-width currency signs typed by Japanese and Korean input methods.
const WIDE_SIGNS: Readonly<Record<string, string>> = { "\uffe5": "\u00a5", "\uffe1": "\u00a3", "\uffe6": "\u20a9" }
const signs = (text: string) => text.replace(/[\uffe5\uffe1\uffe6]/g, (char) => WIDE_SIGNS[char])

const currencyMarks = new Map<string, readonly string[]>()

/** The symbols and code for a currency. Longest first. Long marks must be matched before short ones. */
function marksOfCurrency(currency: string, locale: string): readonly string[] {
  const key = `${locale} ${currency}`
  let marks = currencyMarks.get(key)
  if (!marks) {
    const found = new Set([currency])
    for (const language of [locale, "en"]) {
      for (const currencyDisplay of ["symbol", "narrowSymbol"] as const) {
        const parts = numberFormatter(language, { style: "currency", currency, currencyDisplay }).formatToParts(1)
        found.add(signs(parts.find((part) => part.type === "currency")?.value ?? currency))
      }
    }
    marks = [...found].sort((a, b) => b.length - a.length)
    currencyMarks.set(key, marks)
  }
  return marks
}

/** Removes a mark from either end. The number's sign can be before or after the mark. */
function withoutMark(text: string, marks: readonly string[]): string {
  const value = signs(text).trim()
  const same = (part: string, mark: string) => part.toLowerCase() === mark.toLowerCase()
  for (const mark of marks) {
    if (same(value.slice(-mark.length), mark)) return value.slice(0, -mark.length)
    const sign = /^[+\-\u2212]?\s*/.exec(value)?.[0] ?? ""
    const rest = value.slice(sign.length)
    if (same(rest.slice(0, mark.length), mark)) return sign.trim() + rest.slice(mark.length).trimStart()
  }
  return text
}

/** Ignores the property's currency or unit mark. */
export function parsePropertyNumber(text: string, config: PropertyConfig | undefined, locale: string): ParsedNumber {
  const format = numberFormatOf(config)
  const marks = format === "currency" ? marksOfCurrency(currencyOf(config)!, locale) : format === "unit" ? [signs(unitOf(config)!)] : []
  const bare = withoutMark(text, marks)
  // A mark alone is invalid rather than empty.
  return bare.trim() === "" && text.trim() !== "" ? { kind: "invalid" } : parseNumberInput(bare, locale)
}
