/**
 * The slash list's rows, built once from the registry and shared by the typed
 * `/` menu and the gutter's insert menu, so a block never exists in one and
 * not the other.
 */

import type { SlashEntry } from '../registry/build';
import type { SlashGroup } from '../registry/types';
import { useI18nStore } from '../../../i18n/store';
import { createTranslate } from '../../../i18n/translate';
import type { MenuRow } from './menu-view';
import { searchCandidates } from './search';

/** Section heading text, resolved from the group the entry declares. */
const GROUP_LABEL_KEY: Readonly<Record<SlashGroup, string>> = {
  text: 'SlashGroupBasic',
  insert: 'SlashGroupInsert',
};

/** Hints that only teach a fence the importer reads, not something typing turns into a block. */
const NOT_TYPED = new Set(['$$']);

export interface SlashRow extends MenuRow {
  readonly entry: SlashEntry;
  readonly candidates: readonly string[];
}

/** Reads the active bundle at call time, so it follows a language change. */
export function defaultTranslate(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)('NotesEditor', key);
}

export function buildRows(entries: readonly SlashEntry[], translate: (key: string) => string): readonly SlashRow[] {
  return entries.map((entry) => {
    const label = translate(entry.label);
    const description = translate(entry.description);
    return {
      entry,
      key: entry.label,
      group: GROUP_LABEL_KEY[entry.group],
      tile: { icon: entry.icon },
      label,
      description,
      aside: entry.hint && !NOT_TYPED.has(entry.hint) ? entry.hint : '',
      // Both the resolved strings and the keys behind them: the first follows
      // the UI language, the second keeps the English names findable in a UI
      // that is not in English.
      candidates: searchCandidates([
        label,
        description,
        entry.hint,
        entry.label,
        entry.nodeName,
        ...(entry.keywords ?? []),
      ]),
    };
  });
}
