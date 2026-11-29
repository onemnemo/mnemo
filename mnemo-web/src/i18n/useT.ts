import { useMemo } from "react"

import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import type { TranslateFn } from "@/i18n/types"

export function useT(): TranslateFn {
  const bundle = useI18nStore((s) => s.bundle)
  return useMemo(() => createTranslate(bundle), [bundle])
}
