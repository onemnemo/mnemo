import { useEffect } from 'react';

import { useT } from '@/i18n/useT';
import { toast } from '@/stores/toast';

import { labelOf } from './language-names';
import type { ProofingLanguage } from './types';
import { useLanguageNamer } from './useLanguageNamer';

/** Languages already announced, by id and revision, so a poll or a second surface says nothing twice. */
const announced = new Set<string>();

/** Broken languages in `inUse` that have not been announced yet. Marks them announced. */
export function takeNewlyBroken(
  languages: readonly ProofingLanguage[],
  inUse: readonly string[],
): ProofingLanguage[] {
  const fresh: ProofingLanguage[] = [];
  for (const language of languages) {
    if (language.state !== 'broken' || !inUse.includes(language.id)) continue;
    const key = `${language.id}@${language.revision}`;
    if (announced.has(key)) continue;
    announced.add(key);
    fresh.push(language);
  }
  return fresh;
}

/** One warning the first time a language in use cannot be read. */
export function useBrokenLanguageToast(
  languages: readonly ProofingLanguage[] | undefined,
  inUse: readonly string[],
): void {
  const t = useT();
  const namer = useLanguageNamer();
  useEffect(() => {
    if (!languages) return;
    for (const language of takeNewlyBroken(languages, inUse)) {
      toast.warning(t('Settings', 'ProofingLanguageBrokenFormat', { 0: labelOf(language, languages, namer) }));
    }
  }, [languages, inUse, t, namer]);
}

/** Forgets what was announced. For tests. */
export function resetBrokenLanguageToasts(): void {
  announced.clear();
}
