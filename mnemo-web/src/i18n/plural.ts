import { useI18nStore } from "@/i18n/store"
import type { TranslateFn } from "@/i18n/types"

// Japanese repeats the same text under both keys.
export interface PluralKeys {
  one: string
  many: string
}

const rulesByLocale = new Map<string, Intl.PluralRules>()

function rulesFor(locale: string): Intl.PluralRules {
  let rules = rulesByLocale.get(locale)
  if (!rules) {
    try {
      rules = new Intl.PluralRules(locale)
    } catch {
      rules = new Intl.PluralRules("en")
    }
    rulesByLocale.set(locale, rules)
  }
  return rules
}

// Only the CLDR one category reads the one key. Zero reads many.
export function pluralKey(keys: PluralKeys, count: number, locale?: string): string {
  const category = rulesFor(locale ?? useI18nStore.getState().language).select(count)
  return category === "one" ? keys.one : keys.many
}

const formatsByLocale = new Map<string, Intl.NumberFormat>()

export function formatCount(count: number, locale?: string): string {
  const tag = locale ?? useI18nStore.getState().language
  let format = formatsByLocale.get(tag)
  if (!format) {
    try {
      format = new Intl.NumberFormat(tag)
    } catch {
      format = new Intl.NumberFormat("en")
    }
    formatsByLocale.set(tag, format)
  }
  return format.format(count)
}

// Falls back to Base_other then Base. A key is present when translate returns something other than the key.
export function pluralKeyFor(translate: (key: string) => string, base: string, count: number, locale?: string): string {
  const category = rulesFor(locale ?? useI18nStore.getState().language).select(count)
  for (const key of [`${base}_${category}`, `${base}_other`]) {
    if (translate(key) !== key) return key
  }
  return base
}

// The count replaces any param with the same name.
export function tPlural(
  t: TranslateFn,
  ns: string,
  keys: PluralKeys | string,
  count: number,
  params?: Record<string, string | number>,
  locale?: string,
): string {
  const key = typeof keys === "string" ? pluralKeyFor((candidate) => t(ns, candidate), keys, count, locale) : pluralKey(keys, count, locale)
  return t(ns, key, { ...params, count: formatCount(count, locale) })
}
