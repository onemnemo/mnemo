import { useMemo } from 'react';

import { useI18nStore } from '@/i18n/store';

import { createLanguageNamer, type LanguageNamer } from './language-names';

export function useLanguageNamer(): LanguageNamer {
  const language = useI18nStore((state) => state.language);
  return useMemo(() => createLanguageNamer(language), [language]);
}
