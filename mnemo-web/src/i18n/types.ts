export type TranslationBundle = Record<string, Record<string, string>>

export interface Language {
  code: string
  name: string
  nativeName: string
}

export type TranslateFn = (ns: string, key: string, params?: Record<string, string | number>) => string
