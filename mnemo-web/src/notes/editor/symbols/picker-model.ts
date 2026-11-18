/**
 * What the symbol picker shows and how the arrow keys walk it. Pure, so the
 * grid's geometry is tested without a DOM.
 */

import { SYMBOL_CATALOG, SYMBOL_GROUP_LABEL_KEY, type SymbolEntry, type SymbolGroup } from './catalog';
import { searchSymbols, symbolByName } from './search';

export const PICKER_COLUMNS = 9;

export type PickerSectionKey = SymbolGroup | 'recent' | 'results';

export interface PickerSection {
  readonly key: PickerSectionKey;
  /** i18n key of the heading in the `NotesEditor` namespace. */
  readonly labelKey: string;
  readonly items: readonly SymbolEntry[];
}

/** The tab for each group, in the order they are drawn. Heading keys are long, so two tabs have short ones. */
export const PICKER_TABS: readonly { readonly key: SymbolGroup | 'recent'; readonly labelKey: string }[] = [
  { key: 'recent', labelKey: SYMBOL_GROUP_LABEL_KEY.recent },
  { key: 'greek', labelKey: SYMBOL_GROUP_LABEL_KEY.greek },
  { key: 'operators', labelKey: SYMBOL_GROUP_LABEL_KEY.operators },
  { key: 'relations', labelKey: 'SymbolTabRelations' },
  { key: 'arrows', labelKey: SYMBOL_GROUP_LABEL_KEY.arrows },
  { key: 'fractions', labelKey: 'SymbolTabFractions' },
  { key: 'currency', labelKey: SYMBOL_GROUP_LABEL_KEY.currency },
  { key: 'typography', labelKey: SYMBOL_GROUP_LABEL_KEY.typography },
];

/** One section per group while browsing, a single ranked section while a query is typed. */
export function pickerSections(query: string, recents: readonly string[]): readonly PickerSection[] {
  if (query.trim().length > 0) {
    const items = searchSymbols(query).map((hit) => hit.entry);
    return items.length > 0 ? [{ key: 'results', labelKey: 'SymbolPickerResults', items }] : [];
  }
  const recent = recents.flatMap((name) => symbolByName(name) ?? []);
  return PICKER_TABS.map(({ key }): PickerSection => ({
    key,
    labelKey: SYMBOL_GROUP_LABEL_KEY[key],
    items: key === 'recent' ? recent : SYMBOL_CATALOG.filter((entry) => entry.group === key),
  })).filter((section) => section.items.length > 0);
}

/** Where a flat cell index sits: its section and its place inside it. */
function locate(sections: readonly PickerSection[], flat: number): { section: number; index: number } {
  let rest = flat;
  for (let section = 0; section < sections.length; section += 1) {
    const length = sections[section]?.items.length ?? 0;
    if (rest < length) return { section, index: rest };
    rest -= length;
  }
  return { section: Math.max(0, sections.length - 1), index: 0 };
}

function firstOf(sections: readonly PickerSection[], section: number): number {
  let total = 0;
  for (let i = 0; i < section; i += 1) total += sections[i]?.items.length ?? 0;
  return total;
}

export type PickerStep = 'left' | 'right' | 'up' | 'down';

/**
 * The cell an arrow key lands on. Up and down move by a row of the section the
 * cell is in and, past its edge, carry the column into the next or previous
 * section, so the key follows the picture and not the flat order.
 */
export function stepCell(sections: readonly PickerSection[], flat: number, step: PickerStep): number {
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  if (total === 0) return -1;
  if (step === 'left') return Math.max(0, flat - 1);
  if (step === 'right') return Math.min(total - 1, flat + 1);

  const { section, index } = locate(sections, flat);
  const length = sections[section]?.items.length ?? 0;
  const column = index % PICKER_COLUMNS;
  const lastRowStart = Math.floor((length - 1) / PICKER_COLUMNS) * PICKER_COLUMNS;

  if (step === 'down') {
    if (index + PICKER_COLUMNS < length) return flat + PICKER_COLUMNS;
    if (index < lastRowStart) return firstOf(sections, section) + length - 1;
    if (section === sections.length - 1) return flat;
    const next = sections[section + 1]?.items.length ?? 0;
    return firstOf(sections, section + 1) + Math.min(column, next - 1);
  }

  if (index >= PICKER_COLUMNS) return flat - PICKER_COLUMNS;
  if (section === 0) return flat;
  const previous = sections[section - 1]?.items.length ?? 0;
  const previousLastRow = Math.floor((previous - 1) / PICKER_COLUMNS) * PICKER_COLUMNS;
  return firstOf(sections, section - 1) + Math.min(previousLastRow + column, previous - 1);
}
