/** The currencies and units the number format menu offers. Pure: the locale is an input. */

import { NOT_A_UNIT_START, numberFormatter } from "./format"

/** The host's limit. */
export const MAX_UNIT = 12

/** A stored code outside this list still shows. */
export const CURRENCIES: readonly string[] = [
  "USD", "EUR", "GBP", "JPY", "NOK", "SEK", "DKK", "CHF", "CAD", "AUD", "NZD", "CNY",
  "INR", "KRW", "SGD", "HKD", "PLN", "CZK", "HUF", "TRY", "BRL", "MXN", "ZAR",
]

const currencyNames = new Map<string, Intl.DisplayNames>()

/** The currency's name, starting with a capital as every menu item does. */
export function currencyName(code: string, locale: string): string {
  let names = currencyNames.get(locale)
  if (!names) {
    names = new Intl.DisplayNames(locale, { type: "currency" })
    currencyNames.set(locale, names)
  }
  const name = names.of(code) ?? code
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

export function currencySymbol(code: string, locale: string): string {
  const parts = numberFormatter(locale, { style: "currency", currency: code }).formatToParts(1)
  return parts.find((part) => part.type === "currency")?.value ?? code
}

/** The unit in what was typed. What would read back as a part of the number is left off its start. */
export function unitFrom(text: string): string {
  return text.replace(NOT_A_UNIT_START, "").slice(0, MAX_UNIT).trim()
}
