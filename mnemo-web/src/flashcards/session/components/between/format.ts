import { useI18nStore } from "@/i18n/store"

export function useLanguage(): string {
  return useI18nStore((s) => s.language)
}

/** The unit of the minutes format on its own, so a figure and its unit can be styled apart. */
export function minutesUnit(fc: (key: string, params?: Record<string, string | number>) => string): string {
  return fc("BetweenMinutesFormat", { 0: "" }).trim()
}
