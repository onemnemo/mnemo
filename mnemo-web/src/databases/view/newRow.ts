/** Defaults for new rows and the count of cells a type change empties. */

import type { DatabaseRow, WritableCell } from '../api';
import { convert, read, specOf } from '../model/registry';
import { type CellValue, isEmptyCell } from '../model/cell';
import { type DatabaseSchema, type Property, propertyById, type View } from '../model/schema';
import { compileFilter } from './conditions';
import { groupPropertyOf } from './engine';

/** Only used to check if a filter is active. Zone and locale do not affect that. */
const VALIDITY_CONTEXT = { zone: 'UTC', locale: 'en' };

function optionIsLive(property: Property, id: string): boolean {
  return (property.config?.options ?? []).some(
    (element) => element.kind === 'item' && element.item.id === id && element.item.deleted !== true,
  );
}

function cellForOption(property: Property, id: string): WritableCell | null {
  if (!optionIsLive(property, id)) {
    return null;
  }
  switch (property.type) {
    case 'select':
      return { kind: 'option', tag: 'select', optionId: id };
    case 'status':
      return { kind: 'option', tag: 'status', optionId: id };
    case 'multi':
      return { kind: 'multi', optionIds: [id] };
    default:
      return null;
  }
}

function cellFromFilter(property: Property, condition: string, value: unknown): WritableCell | null {
  switch (property.type) {
    case 'select':
    case 'status':
      return condition === 'is' && Array.isArray(value) && value.length === 1 && typeof value[0] === 'string'
        ? cellForOption(property, value[0])
        : null;
    case 'multi':
      return condition === 'contains' && Array.isArray(value) && value.length === 1 && typeof value[0] === 'string'
        ? cellForOption(property, value[0])
        : null;
    case 'check':
      return condition === 'is' && typeof value === 'boolean' ? { kind: 'check', value } : null;
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return condition === 'is' && typeof value === 'string' && value !== ''
        ? { kind: 'text', tag: property.type, value }
        : null;
    default:
      return null;
  }
}

function cellFromGroup(property: Property, groupKey: string): WritableCell | null {
  if (property.type === 'check') {
    return groupKey === 'check:true' || groupKey === 'check:false'
      ? { kind: 'check', value: groupKey === 'check:true' }
      : null;
  }
  if (property.type === 'text' || property.type === 'url' || property.type === 'email' || property.type === 'phone') {
    return groupKey.startsWith('text:') ? { kind: 'text', tag: property.type, value: groupKey.slice(5) } : null;
  }
  if (property.type === 'number') {
    const value = groupKey.startsWith('num:') ? Number(groupKey.slice(4)) : Number.NaN;
    return Number.isFinite(value) ? { kind: 'number', value } : null;
  }
  if (property.type === 'date') {
    return /^month:\d{4}-\d{2}$/.test(groupKey) ? { kind: 'date', value: { start: `${groupKey.slice(6)}-01` } } : null;
  }
  return groupKey.startsWith('opt:') ? cellForOption(property, groupKey.slice(4)) : null;
}

/**
 * Cells that keep a new row visible in the view. An active `is` filter sets a value and `contains` sets one for a
 * multi. The first filter on a property is used. The group value replaces it but a multi gets both. `groupKey`
 * comes from `runView`.
 */
export function newRowCells(view: View, schema: DatabaseSchema, groupKey: string): Record<string, WritableCell> {
  const cells: Record<string, WritableCell> = {};
  for (const element of view.filters ?? []) {
    if (element.kind !== 'item' || element.item.propertyId === undefined || element.item.condition === undefined) {
      continue;
    }
    const { propertyId, condition } = element.item;
    const property = propertyById(schema, propertyId);
    if (!property || property.deleted === true || propertyId in cells) {
      continue;
    }
    if (!compileFilter(element.item, property, VALIDITY_CONTEXT)) {
      continue;
    }
    const cell = cellFromFilter(property, condition, element.item.value);
    if (cell) {
      cells[propertyId] = cell;
    }
  }
  const groupProperty = groupPropertyOf(view, schema);
  if (groupProperty) {
    const cell = cellFromGroup(groupProperty, groupKey);
    if (cell) {
      const filtered = cells[groupProperty.id];
      cells[groupProperty.id] =
        cell.kind === 'multi' && filtered?.kind === 'multi'
          ? { kind: 'multi', optionIds: [...new Set([...cell.optionIds, ...filtered.optionIds])] }
          : cell;
    }
  }
  return cells;
}

/** Status properties that must start empty. Otherwise the host sets the default status and the row moves. Properties set in `cells` are skipped. */
export function newRowClear(
  view: View,
  schema: DatabaseSchema,
  groupKey: string,
  cells: Readonly<Record<string, WritableCell>>,
): string[] {
  const clear = new Set<string>();
  const groupProperty = groupPropertyOf(view, schema);
  if (groupProperty?.type === 'status' && groupKey === 'none') {
    clear.add(groupProperty.id);
  }
  for (const element of view.filters ?? []) {
    if (element.kind !== 'item' || element.item.propertyId === undefined || element.item.condition !== 'is_empty') {
      continue;
    }
    const property = propertyById(schema, element.item.propertyId);
    if (property?.type === 'status' && property.deleted !== true && compileFilter(element.item, property, VALIDITY_CONTEXT)) {
      clear.add(property.id);
    }
  }
  // The host rejects a property that is both set and cleared.
  return [...clear].filter((id) => !(id in cells));
}

/** The longest option name the host makes from a value on a type change. */
const MAX_OPTION_NAME = 200;
const OPTION_TYPES = new Set(['select', 'multi', 'status']);

/** The option name the host creates from this cell on a change to select, multi or status. Null if none. */
function mintedName(cell: CellValue): string | null {
  // The host leaves these unchanged because a name cannot hold an end date or time zone.
  if (cell.kind === 'date' && (cell.value.end || cell.value.tz)) {
    return null;
  }
  const text = convert(cell, 'text', undefined);
  if (text?.kind !== 'text' || (cell.kind !== 'text' && cell.kind !== 'number' && cell.kind !== 'date')) {
    return null;
  }
  const name = text.value.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, '');
  return name === '' || name.length > MAX_OPTION_NAME ? null : name;
}

/**
 * Counts rows that show a value now and would be empty after changing to `toType`. Trashed rows and empty cells
 * are skipped. Text, number and date become options for select, multi and status. Multi values are checked as
 * one string although the host splits them on ", ".
 */
export function emptyAfterConversion(rows: readonly DatabaseRow[], property: Property, toType: string): number {
  if (specOf(property.type) === null || property.type === toType) {
    return 0;
  }
  let count = 0;
  for (const row of rows) {
    const stored = row.values[property.id];
    if (row.held || stored === undefined) {
      continue;
    }
    const now = read(row, property);
    if (now === null || isEmptyCell(now)) {
      continue;
    }
    if (OPTION_TYPES.has(toType) && mintedName(stored) !== null) {
      continue;
    }
    const after = convert(stored, toType, property.config?.options);
    if (after === null || isEmptyCell(after)) {
      count += 1;
    }
  }
  return count;
}
