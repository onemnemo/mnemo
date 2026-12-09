/** Small readers the filter, sort and total code share. Pure: no React, no clock. */

import { isEmptyCell } from '../model/cell';
import { read, readInstant, type ReadableRow } from '../model/registry';
import type { Property } from '../model/schema';
import { isLiveOption } from '../table/option-list';

/**
 * True when the property holds nothing for the row. Created and edited are empty only without a stamp. A
 * deleted option counts as nothing, as it is not drawn.
 */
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

/** The locale as a canonical tag; English when the tag is not one, so a bad input cannot throw mid-sort. */
export function resolveLocale(locale: string): string {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? 'en';
  } catch {
    return 'en';
  }
}

/** NFC, then lower case in the locale. Accents stay. */
export function foldText(text: string, locale: string): string {
  return text.normalize('NFC').toLocaleLowerCase(locale);
}

/** Code unit order, the order the host sorts keys in. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
