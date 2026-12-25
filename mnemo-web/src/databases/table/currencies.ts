/** Currencies and units for the number format menu. */

import { NOT_A_UNIT_START, numberFormatter, perLocale } from "./format"

/** The host's limit. */
export const MAX_UNIT = 12

/** Stored codes that are not in this list are still shown. */
export const CURRENCIES: readonly string[] = [
  "USD", "EUR", "GBP", "JPY", "NOK", "SEK", "DKK", "CHF", "CAD", "AUD", "NZD", "CNY",
  "INR", "KRW", "SGD", "HKD", "PLN", "CZK", "HUF", "TRY", "BRL", "MXN", "ZAR",
]

const namesOf = perLocale((locale) => new Intl.DisplayNames(locale, { type: "currency" }))

/** Capitalized like other menu items. */
export function currencyName(code: string, locale: string): string {
  const name = namesOf(locale).of(code) ?? code
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

export function currencySymbol(code: string, locale: string): string {
  const parts = numberFormatter(locale, { style: "currency", currency: code }).formatToParts(1)
  return parts.find((part) => part.type === "currency")?.value ?? code
}

/** Removes leading characters that would be read as part of the number. */
export function unitFrom(text: string): string {
  return text.replace(NOT_A_UNIT_START, "").slice(0, MAX_UNIT).trim()
}
