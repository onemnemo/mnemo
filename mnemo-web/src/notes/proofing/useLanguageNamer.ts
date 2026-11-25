import { useMemo } from 'react';

import { useI18nStore } from '@/i18n/store';

import { createLanguageNamer, type LanguageNamer } from './language-names';

/** The namer for the app's current UI language. */
export function useLanguageNamer(): LanguageNamer {
  const language = useI18nStore((state) => state.language);
  return useMemo(() => createLanguageNamer(language), [language]);
}
