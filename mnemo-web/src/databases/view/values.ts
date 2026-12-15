/** Helpers shared by filtering, sorting and totals. */

import { isEmptyCell } from '../model/cell';
import { read, readInstant, type ReadableRow } from '../model/registry';
import type { Property } from '../model/schema';
import { isLiveOption } from '../table/option-list';

/** Created and edited are empty only without a timestamp. A deleted option counts as empty because it is not drawn. */
export function isEmptyFor(row: ReadableRow, property: Property): boolean {
  if (property.type === 'created' || property.type === 'edited') {
    return readInstant(row, property.type) === null;
  }
  const cell = read(row, property);
  if (cell?.kind === 'option') {
    return !isLiveOption(property, cell.optionId);
  }
  if (cell?.kind === 'multi') {
    return !cell.optionIds.some((id) => isLiveOption(property, id));
  }
  return cell === null || isEmptyCell(cell);
}

/** Falls back to English for an invalid tag to avoid throwing during a sort. */
export function resolveLocale(locale: string): string {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? 'en';
  } catch {
    return 'en';
  }
}

/** Accents are kept. */
export function foldText(text: string, locale: string): string {
  return text.normalize('NFC').toLocaleLowerCase(locale);
}

/** The host sorts keys in code unit order. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
