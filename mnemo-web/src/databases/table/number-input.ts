/** Reads a number typed into a cell in the app's locale. Pure: the locale is an input. */

export type ParsedNumber = { readonly kind: "empty" } | { readonly kind: "number"; readonly value: number } | { readonly kind: "invalid" }

function marksOf(locale: string): { decimal: string; group: string } {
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
}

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
 * group mark, and a single "," with no "." as a decimal comma, as the filter field reads them. A trailing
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
