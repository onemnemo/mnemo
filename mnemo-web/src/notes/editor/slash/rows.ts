import type { SlashEntry } from '../registry/build';
import type { EditorServices, SlashGroup } from '../registry/types';
import type { MenuRow } from './menu-view';
import { searchCandidates } from './search';

const GROUP_LABEL_KEY: Readonly<Record<SlashGroup, string>> = {
  text: 'SlashGroupBasic',
  insert: 'SlashGroupInsert',
};

const NOT_TYPED = new Set(['$$']);

export interface SlashRow extends MenuRow {
  readonly entry: SlashEntry;
  readonly candidates: readonly string[];
}

/** The rows a menu offers. An entry can be unavailable in some editors, such as databases where none can be made. */
export function availableRows(
  rows: readonly SlashRow[],
  services: EditorServices | undefined,
): readonly SlashRow[] {
  return rows.filter((row) => row.entry.available?.(services) ?? true);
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
      // The keys keep the English names findable.
      candidates: searchCandidates([
        label,
        description,
        entry.hint,
        entry.label,
        entry.nodeName,
        ...(entry.keywords ?? []),
        ...(entry.aliasKeys ?? []).map(translate),
      ]),
    };
  });
}
