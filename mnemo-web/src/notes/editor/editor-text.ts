import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';

/** A NotesEditor string in the active language. The bundle is read at call time, so it follows a language change. */
export function editorText(key: string, params?: Record<string, string | number>): string {
  return createTranslate(useI18nStore.getState().bundle)('NotesEditor', key, params);
}
