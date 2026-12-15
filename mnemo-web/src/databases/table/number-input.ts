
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
    // Unknown locales are read like English.
  }
  return { decimal, group }
}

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
