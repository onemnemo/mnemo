/** Reads a number typed into a cell in the app's locale. Pure: the locale is an input. */

import type { PropertyConfig } from "../model/schema"
import { currencyOf, numberFormatOf, numberFormatter, perLocale, tidyNumber, unitOf } from "./format"

export type ParsedNumber = { readonly kind: "empty" } | { readonly kind: "number"; readonly value: number } | { readonly kind: "invalid" }

/** A stored number as a field shows it: no grouping, with the decimal mark `parseNumberInput` reads back in the same locale. */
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
    // An unknown locale reads like English.
  }
  return { decimal, group }
})

// \s takes in the no-break spaces some locales group with.
const SPACES = /\s/g
const MINUS = /−/g
// Full-width digits and marks, which Japanese and Chinese input methods type.
const WIDE = /[０-９＋，－．％]/g
const PLAIN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

const escape = (mark: string) => mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Text as a number. Group marks count only in runs of three digits that do not start with a lone zero,
 * so "1,250" is 1250 and "0.250" is a decimal. A "." is read as the decimal mark wherever it is not a
 * group mark, and a single "," with no "." as a decimal comma. A trailing
 * "%" is dropped, so a percent column takes what it shows.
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

// The signs Japanese and Korean input methods type.
const WIDE_SIGNS: Readonly<Record<string, string>> = { "\uffe5": "\u00a5", "\uffe1": "\u00a3", "\uffe6": "\u20a9" }
const signs = (text: string) => text.replace(/[\uffe5\uffe1\uffe6]/g, (char) => WIDE_SIGNS[char])

const currencyMarks = new Map<string, readonly string[]>()

/** What a currency can be written with: its symbol here and in English, the short symbol, and the code. Longest first. */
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

/** The text without one of `marks` at either end. The sign of the number may stand before the mark or after it. */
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

/** Text as a number of one property. What the property writes around its numbers is read past. */
export function parsePropertyNumber(text: string, config: PropertyConfig | undefined, locale: string): ParsedNumber {
  const format = numberFormatOf(config)
  const marks = format === "currency" ? marksOfCurrency(currencyOf(config)!, locale) : format === "unit" ? [signs(unitOf(config)!)] : []
  const bare = withoutMark(text, marks)
  // The mark alone is not an empty cell.
  return bare.trim() === "" && text.trim() !== "" ? { kind: "invalid" } : parseNumberInput(bare, locale)
}
