import { useI18nStore } from "@/i18n/store"

export function useLanguage(): string {
  return useI18nStore((s) => s.language)
}

/** The date a deck was last studied, short, in the reader's language. */
export function shortDate(iso: string | null, language: string): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(language, { month: "short", day: "numeric" }).format(date)
}

/** The unit of the minutes format on its own, so a figure and its unit can be styled apart. */
export function minutesUnit(fc: (key: string, params?: Record<string, string | number>) => string): string {
  return fc("BetweenMinutesFormat", { 0: "" }).trim()
}
