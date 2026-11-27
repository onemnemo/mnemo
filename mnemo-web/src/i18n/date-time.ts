import { useCallback } from "react"

import { useI18nStore } from "@/i18n/store"
import { intlLocale } from "@/i18n/intl-locale"

const formats = new Map<string, Intl.DateTimeFormat>()

/** A date and time as the app shows them, such as "Mar 4, 2026, 3:05 PM", in an Intl locale. */
export function formatDateTime(locale: string, value: Date | string | number): string {
  let format = formats.get(locale)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" })
    formats.set(locale, format)
  }
  return format.format(new Date(value))
}

/** `formatDateTime` in the active UI language, following a language change. */
export function useDateTimeFormat(): (value: Date | string | number) => string {
  const language = useI18nStore((state) => state.language)
  return useCallback((value) => formatDateTime(intlLocale(language), value), [language])
}
