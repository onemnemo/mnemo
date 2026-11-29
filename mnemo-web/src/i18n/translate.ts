import type { TranslateFn, TranslationBundle } from "./types"

export function createTranslate(bundle: TranslationBundle): TranslateFn {
  return (ns, key, params) => {
    const value = bundle[ns]?.[key]
    if (value === undefined) return key
    if (!params) return value
    return value.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
  }
}
